package org.assimbly.gateway.config.importing;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathExpression;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.domain.Header;
import org.assimbly.gateway.domain.Message;
import org.assimbly.gateway.repository.MessageRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

@Service
// Spring only rolls back on unchecked exceptions by default, and the import methods throw checked ones
@Transactional(rollbackFor = Exception.class)
public class ImportXMLMessages {

    private final Logger log = LoggerFactory.getLogger(ImportXMLMessages.class);

    @Autowired
    private MessageRepository messageRepository;

    private Map<String, String> messagesIdMap;

    public void setMessagesFromXML(Document doc) throws Exception {
        // create messages
        List<String> messageIds = ImportXMLUtil.getList(doc, "/dil/core/messages/message/id/text()");

        if (messageIds.isEmpty()) {
            return;
        }

        log.info("Importing messages");

        XPathFactory xpathFactory = XPathFactory.newInstance();
        XPath xPath = xpathFactory.newXPath();

        messagesIdMap = new HashMap<>();

        for (String messageId : messageIds) {
            // A Response's message is generated on export; the Response Step keeps its own settings.
            if (ImportXMLFlows.isResponseMessage(messageId)) {
                continue;
            }
            setMessageFromXML(doc, messageId);
        }

        for (Map.Entry<String, String> entry : messagesIdMap.entrySet()) {
            updateMessageIdsFromXml(doc, entry);
        }

        NodeList messagesIdNodes = (NodeList) xPath
            .compile("/dil/integrations/integration/flows/flow/*/*/*/block[type='message']/id")
            .evaluate(doc, XPathConstants.NODESET);

        for (int i = 0; i < messagesIdNodes.getLength(); i++) {
            String updateId = messagesIdNodes.item(i).getTextContent();
            messagesIdNodes.item(i).setTextContent(updateId.replace("id", ""));
        }

        NodeList messageNodes = (NodeList) xPath.compile("/dil/core/messages/*/id").evaluate(doc, XPathConstants.NODESET);

        for (int i = 0; i < messageNodes.getLength(); i++) {
            String updateId = messageNodes.item(i).getTextContent();
            messageNodes.item(i).setTextContent(updateId.replace("id", ""));
        }

        log.info("Importing messages finished");
    }

    public void setMessageFromXML(Document doc, String messageId) throws Exception {
        XPathFactory xpathFactory = XPathFactory.newInstance();
        XPath xPath = xpathFactory.newXPath();

        String messageName = xPath.evaluate("/dil/core/messages/message[id=" + messageId + "]/name", doc);

        Message message;
        Set<Header> headers;
        try {
            Long.parseLong(messageId, 10);
            Optional<Message> messageOptional = messageRepository.findByName(messageName);

            if (messageOptional.isEmpty()) {
                log.debug("Create new message: " + messageName);
                message = new Message();
                headers = new HashSet<>();
                message.setId(null);
                if (messageName == null || messageName.isEmpty()) {
                    message.setName(messageId);
                } else {
                    message.setName(messageName);
                }
            } else {
                log.debug("Update message: " + messageName);
                message = messageOptional.get();
                headers = message.getHeaders();
            }
        } catch (NumberFormatException _) {
            message = new Message();
            headers = new HashSet<>();
            if (messageName == null || messageName.isEmpty()) {
                message.setName(messageId);
            } else {
                message.setName(messageName);
            }
        }

        log.debug("Get Header: " + messageName);

        // Create XPath object
        XPathExpression expr = xPath.compile("/dil/core/messages/message[id='" + messageId + "']/headers/*");

        NodeList nodes = (NodeList) expr.evaluate(doc, XPathConstants.NODESET);

        log.debug("Set Header: " + messageName);

        mergeHeaders(message, headers, nodes);

        if (message != null && headers != null) {
            log.debug("Import into database: " + messageName);

            message = messageRepository.save(message);

            message.setHeaders(headers);

            message = messageRepository.save(message);

            String generatedmessageId = message.getId().toString();

            messagesIdMap.put(messageId, generatedmessageId);
        }

        log.info("Finished importing message: {}", messageName);
    }

    private void mergeHeaders(Message message, Set<Header> headers, NodeList nodes) {
        Map<String, Header> map = new ConcurrentHashMap<>();
        for (Header s : headers) {
            map.put(s.getKey(), s);
        }

        for (int i = 0; i < nodes.getLength(); i++) {
            Element node = (Element) nodes.item(i);
            String key;
            String value;
            String type;
            String language;
            if (node.getNodeName().equals("header") && node.getElementsByTagName("name").getLength() > 0) {
                // The layout the runtime reads: <header><name/><value/><language/><type/></header>
                key = childText(node, "name");
                value = childText(node, "value");
                type = childText(node, "type");
                language = childText(node, "language");
            } else {
                // The layout older exports wrote: <Name type="header" language="constant">value</Name>
                key = node.getNodeName();
                value = node.getTextContent();
                type = node.getAttribute("type");
                language = node.getAttribute("language");
            }
            type = type.isEmpty() ? "header" : type;
            language = language.isEmpty() ? "constant" : language;
            Header header;

            if (map.containsKey(key)) {
                header = map.get(key);
                header.setKey(key);
                header.setValue(value);
                headers.add(header);
            } else {
                header = new Header();
                header.setKey(key);
                header.setValue(value);
                header.setType(type);
                header.setLanguage(language);
                header.setMessage(message);
                headers.add(header);
            }
        }
    }

    private static String childText(Element element, String name) {
        NodeList children = element.getElementsByTagName(name);
        return children.getLength() > 0 ? children.item(0).getTextContent() : "";
    }

    public void updateMessageIdsFromXml(Document doc, Map.Entry<String, String> entry) throws Exception {
        XPathFactory xpathFactory = XPathFactory.newInstance();
        XPath xPath = xpathFactory.newXPath();

        String messageId = entry.getKey();
        String generatedmessageId = entry.getValue();

        log.debug("Update Message ID: " + messageId + ". New Message ID: " + generatedmessageId);

        //update message id to the generated id
        if (!messageId.equals(generatedmessageId)) {
            NodeList messageNodes = (NodeList) xPath
                .compile("/dil/core/messages/message[id=" + messageId + "]/id/text()")
                .evaluate(doc, XPathConstants.NODESET);
            messageNodes.item(0).setTextContent("id" + generatedmessageId);

            NodeList messagesIdNodes = (NodeList) xPath
                .compile("/dil/integrations/integration/flows/flow/*/*/*/block[id=" + messageId + "]/id")
                .evaluate(doc, XPathConstants.NODESET);

            for (int i = 0; i < messagesIdNodes.getLength(); i++) {
                messagesIdNodes.item(i).setTextContent("id" + generatedmessageId);
            }
        }
    }
}
