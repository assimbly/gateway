package org.assimbly.gateway.db.mongo;

import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;
import org.assimbly.gateway.authenticate.domain.Tenant;
import org.assimbly.gateway.authenticate.domain.User;
import org.assimbly.gateway.exception.EnvironmentValueNotFoundException;
import org.assimbly.gateway.tenant.TenantAccessPolicy;
import org.assimbly.gateway.variables.domain.EnvironmentValue;
import org.assimbly.gateway.variables.domain.TenantVariable;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class MongoDao {

    private static final Logger LOG = LoggerFactory.getLogger(MongoDao.class);

    private static final String TENANT_VARIABLES_COLLECTION_NAME = "tenant_variables";

    private static final String CREATED_BY_SYSTEM = "System";
    private static final String UPDATED_BY_SYSTEM = "System";

    private static final String TENANT_VARIABLE_EXPRESSION = "@\\{(.*?)}";

    private static volatile Supplier<String> configuredTenantSupplier = () -> null;

    private String database;

    public MongoDao() {}

    public MongoDao(String database) {
        this.database = database;
    }

    public static void setConfiguredTenantSupplier(Supplier<String> supplier) {
        configuredTenantSupplier = supplier != null ? supplier : () -> null;
    }

    private static MongoDatabase getTenantDatabase(String tenant) {
        String authorizedTenant = TenantAccessPolicy.enforceMongoTenantAccess(tenant, configuredTenantSupplier.get());
        return MongoClientProvider.getInstance().getDatabase(authorizedTenant);
    }

    /**
     * Find the user belonging to the given email and password in the
     * database belonging to the given tenant.
     *
     * @param email    of the user to find.
     * @param password of the user to find.
     * @return a User object representing the user if found, otherwise null.
     */
    public User findUser(String email, String password) {
        MongoDatabase mongoDatabase = MongoClientProvider.getInstance().getDatabase(database);

        Document query = new Document(User.EMAIL_FIELD, email).append(User.PASSWORD_DIGEST_FIELD, password);
        Document userDocument = mongoDatabase.getCollection("users").find(query).first();
        if (userDocument != null) {
            return User.fromDocument(userDocument); // Convert Document to User object
        }
        return null;
    }

    public User findUser(String id) {
        MongoDatabase mongoDatabase = MongoClientProvider.getInstance().getDatabase(database);

        Document query = new Document(User.ID_FIELD, id);
        Document userDocument = mongoDatabase.getCollection("users").find(query).first();
        if (userDocument != null) {
            return User.fromDocument(userDocument); // Convert Document to User object
        }
        return null;
    }

    public User findUserByEmail(String email) {
        MongoDatabase mongoDatabase = MongoClientProvider.getInstance().getDatabase(database);

        Document query = new Document(User.EMAIL_FIELD, email);
        Document userDocument = mongoDatabase.getCollection("users").find(query).first();
        if (userDocument != null) {
            return User.fromDocument(userDocument); // Convert Document to User object
        }
        return null;
    }

    public Tenant findTenant(User user) {
        MongoDatabase mongoDatabase = MongoClientProvider.getInstance().getDatabase(database);

        Document query = new Document(Tenant.ID_FIELD, user.getTenantId());
        Document tenantDocument = mongoDatabase.getCollection("tenants").find(query).first();
        if (tenantDocument != null) {
            return Tenant.fromDocument(tenantDocument);
        }
        return null;
    }

    public void updateAuthenticatorSettings(User user, String secretKey, Boolean usesTwoFactor) {
        MongoDatabase mongoDatabase = MongoClientProvider.getInstance().getDatabase(database);

        mongoDatabase
            .getCollection("users")
            .updateOne(
                new Document(User.ID_FIELD, user.getId()),
                new Document("$set", new Document("secret_key", secretKey).append("uses_two_factor", usesTwoFactor))
            );
    }

    public void removeAuthenticatorSettings(User user) {
        MongoDatabase mongoDatabase = MongoClientProvider.getInstance().getDatabase(database);

        mongoDatabase
            .getCollection("users")
            .updateOne(
                new Document(User.ID_FIELD, user.getId()),
                new Document("$unset", new Document("secret_key", "").append("uses_two_factor", false))
            );
    }

    public static TenantVariable findVariableByName(String variableName, String tenant) {
        return findVariableByName(variableName, tenant, TenantVariable.TenantVarType.TENANT_VARIABLE);
    }

    public static TenantVariable findVariableByName(String variableName, String tenant, TenantVariable.TenantVarType tenantVarType) {
        MongoDatabase mongoDatabase = getTenantDatabase(tenant);
        MongoCollection<Document> collection = mongoDatabase.getCollection(TENANT_VARIABLES_COLLECTION_NAME);

        Document query = new Document()
            .append(TenantVariable.NAME_FIELD, variableName)
            .append(TenantVariable.TYPE_FIELD, tenantVarType.getType());

        Document document = collection.find(query).first();
        if (document != null) {
            return TenantVariable.fromDocument(document);
        }
        return null;
    }

    public static void updateTenantVariable(TenantVariable tenantVariable, String tenant, boolean tenantVariableExist) {
        MongoDatabase mongoDatabase = getTenantDatabase(tenant);
        MongoCollection<Document> collection = mongoDatabase.getCollection(TENANT_VARIABLES_COLLECTION_NAME);
        if (tenantVariableExist) {
            // Targeted update: only what the gateway owns. A full replace would drop fields it does not
            // know (helper_text, tag_ids edits made in the UI) and the pre-migration keys.
            Document set = new Document(TenantVariable.VALUES_FIELD, tenantVariable.valuesToDocuments());
            if (tenantVariable.getCreatedAt() > 0) {
                set.append(TenantVariable.CREATED_AT_FIELD, tenantVariable.getCreatedAt());
            }
            if (tenantVariable.getCreatedBy() != null) {
                set.append(TenantVariable.CREATED_BY_FIELD, tenantVariable.getCreatedBy());
            }
            collection.updateOne(new Document(TenantVariable.ID_FIELD, tenantVariable.get_id()), new Document("$set", set));
        } else {
            collection.insertOne(tenantVariable.toDocument());
        }
    }

    public static String getTenantVariableValue(String tenantVarName, String tenant, String environment) {
        return getTenantVariableValue(tenantVarName, tenant, environment, TenantVariable.TenantVarType.TENANT_VARIABLE);
    }

    public static String getTenantVariableValue(
        String tenantVarName,
        String tenant,
        String environment,
        TenantVariable.TenantVarType tenantVarType
    ) {
        TenantVariable tenantVar = MongoDao.findVariableByName(tenantVarName, tenant, tenantVarType);
        if (tenantVar == null) {
            LOG.info("tenantVar %s of type %s is NULL".formatted(tenantVarName, tenantVarType.getType()));
            return null;
        }

        StringBuffer output = new StringBuffer();
        String tenantVariableValue = tenantVar
            .find(environment)
            .orElseThrow(() ->
                new EnvironmentValueNotFoundException(
                    "Tenant variable (" + tenantVarName + ") value not found for environment: " + environment
                )
            )
            .getValue();

        Pattern pattern = Pattern.compile(TENANT_VARIABLE_EXPRESSION);
        Matcher matcher = pattern.matcher(tenantVariableValue);

        while (matcher.find()) {
            String internalTenantVarName = matcher.group(1);

            TenantVariable internalTenantVar = findVariableByName(internalTenantVarName, tenant);
            if (internalTenantVar != null) {
                Optional<EnvironmentValue> optionalEnvironmentValue = internalTenantVar.find(environment);
                if (optionalEnvironmentValue.isPresent()) {
                    internalTenantVarName = optionalEnvironmentValue.get().getValue();
                } else {
                    internalTenantVarName = "";
                }
            } else {
                internalTenantVarName = "";
            }

            matcher.appendReplacement(output, Matcher.quoteReplacement(internalTenantVarName));
        }
        matcher.appendTail(output);
        return output.toString();
    }

    public static void saveTenantVariable(String tenantVarName, String tenantVarValue, String tenant, String environment) {
        saveTenantVariable(tenantVarName, tenantVarValue, tenant, environment, TenantVariable.TenantVarType.TENANT_VARIABLE);
    }

    public static void saveTenantVariable(
        String tenantVarName,
        String tenantVarValue,
        String tenant,
        String environment,
        TenantVariable.TenantVarType tenantVarType
    ) {
        TenantVariable tenantVariable = findVariableByName(tenantVarName, tenant, tenantVarType);
        boolean tenantVariableExist = !Objects.isNull(tenantVariable);

        tenantVariable = initTenantVariable(tenantVariable, tenantVarType, tenantVarName, environment, tenantVariableExist);

        Optional<EnvironmentValue> tenantVariableOptional = tenantVariable.find(environment);

        if (tenantVariableOptional.isPresent()) {
            EnvironmentValue variable = tenantVariableOptional.get();

            variable.setEncrypted(false);
            variable.setValue(tenantVarValue);
            variable.setLastUpdate(Instant.now().toEpochMilli());
            variable.setUpdatedBy(UPDATED_BY_SYSTEM);

            updateTenantVariable(tenantVariable, tenant, tenantVariableExist);
        }
    }

    private static TenantVariable initTenantVariable(
        TenantVariable tenantVariable,
        TenantVariable.TenantVarType tenantVarType,
        String tenantVarName,
        String environment,
        boolean tenantVariableExist
    ) {
        if (!tenantVariableExist) {
            tenantVariable = new TenantVariable(tenantVarName);
            tenantVariable.set_type(tenantVarType.getType());
        }
        if (StringUtils.isEmpty(tenantVariable.getCreatedBy())) {
            tenantVariable.setCreatedBy(CREATED_BY_SYSTEM);
        }
        if (tenantVariable.getCreatedAt() == 0) {
            tenantVariable.setCreatedAt(Instant.now().toEpochMilli());
        }
        if (tenantVariable.find(environment).isEmpty()) {
            tenantVariable.put(new EnvironmentValue(environment));
        }

        return tenantVariable;
    }
}
