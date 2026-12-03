package org.assimbly.gateway.web.rest.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.repository.DataMappingRepository;
import org.assimbly.gateway.service.dto.DataMappingDTO;
import org.assimbly.gateway.service.dto.MapperPreviewRequestDTO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(classes = GatewayApp.class)
class MapperResourceIntTest {

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private DataMappingRepository repository;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context).build();
        repository.deleteAll();
    }

    @Test
    void statelessPreviewEndpointTransformsXmlToJson() throws Exception {
        String script = """
        /** DataSonnet
        version=2.0
        output application/json
        input payload application/xml
        */
        local _num(v) = if v == null then null else if std.isNumber(v) then v else std.parseJson(std.toString(v));
        {
          orderId: payload.Order["@id"],
          total: _num(payload.Order.Total["$"])
        }
        """;
        MapperPreviewRequestDTO req = new MapperPreviewRequestDTO(
            script,
            "<Order id=\"123\"><Total>50.00</Total></Order>",
            "application/xml",
            "application/json"
        );

        MvcResult result = mockMvc
            .perform(post("/api/mapper/preview").contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(req)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.error").doesNotExist())
            .andExpect(jsonPath("$.output").isString())
            .andReturn();

        var body = objectMapper.readTree(result.getResponse().getContentAsString());
        var out = objectMapper.readTree(body.get("output").asText());
        assertThat(out.get("orderId").asText()).isEqualTo("123");
        assertThat(out.get("total").asDouble()).isEqualTo(50.0);
    }

    @Test
    void crudLifecycleAndScriptExport() throws Exception {
        String sampleIr =
            "{\"version\":\"1.0\",\"source\":{\"mimeType\":\"application/xml\",\"schema\":{\"id\":\"s\",\"name\":\"doc\",\"path\":\"\",\"type\":\"object\",\"kind\":\"field\",\"children\":[]}},\"target\":{\"mimeType\":\"application/json\",\"schema\":{\"id\":\"t\",\"name\":\"root\",\"path\":\"\",\"type\":\"object\",\"kind\":\"field\",\"children\":[]}},\"mode\":\"visual\",\"loops\":[],\"mappings\":[{\"id\":\"m1\",\"targetPath\":\"orderId\",\"sourcePaths\":[\"Order/@id\"]}]}";
        String script = "/** DataSonnet\nversion=2.0\noutput application/json\n*/\n{ orderId: payload.Order[\"@id\"] }\n";

        DataMappingDTO createReq = new DataMappingDTO(
            null,
            "Order XML to JSON",
            "Maps order XML to JSON",
            "application/xml",
            "application/json",
            "visual",
            sampleIr,
            script,
            "<Order id=\"1\"/>",
            0,
            null,
            null
        );

        MvcResult createdRes = mockMvc
            .perform(post("/api/mappers").contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(createReq)))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.name").value("Order XML to JSON"))
            .andExpect(jsonPath("$.mappingCount").value(1))
            .andReturn();

        Long id = objectMapper.readTree(createdRes.getResponse().getContentAsString()).get("id").asLong();

        mockMvc.perform(get("/api/mappers")).andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(id));

        mockMvc
            .perform(get("/api/mappers/{id}/script", id))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.containsString("Order-XML-to-JSON.ds")));

        DataMappingDTO updateReq = new DataMappingDTO(
            id,
            "Order XML to JSON v2",
            "Updated",
            "application/xml",
            "application/json",
            "code",
            sampleIr,
            script,
            "<Order id=\"2\"/>",
            1,
            null,
            null
        );

        mockMvc
            .perform(
                put("/api/mappers/{id}", id).contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(updateReq))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.name").value("Order XML to JSON v2"))
            .andExpect(jsonPath("$.mode").value("code"));

        mockMvc.perform(delete("/api/mappers/{id}", id)).andExpect(status().isNoContent());
        assertThat(repository.findById(id)).isEmpty();
    }
}
