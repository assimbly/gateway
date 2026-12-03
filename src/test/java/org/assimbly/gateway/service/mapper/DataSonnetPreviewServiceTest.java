package org.assimbly.gateway.service.mapper;

import static org.assertj.core.api.Assertions.assertThat;

import org.assimbly.gateway.service.dto.MapperPreviewRequestDTO;
import org.assimbly.gateway.service.dto.MapperPreviewResponseDTO;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Validates {@link DataSonnetPreviewService} and the exact DataSonnet code patterns emitted by
 * {@code @assimbly/mapper-core} against the real JVM {@code com.datasonnet:datasonnet-mapper} runtime.
 */
class DataSonnetPreviewServiceTest {

    private final DataSonnetPreviewService service = new DataSonnetPreviewService(5_000L);
    private final ObjectMapper objectMapper = new ObjectMapper();

    @AfterEach
    void tearDown() {
        service.shutdown();
    }

    @Test
    void xmlToJsonWithBadgerFishAttributesTextAndNumberCoercion() throws Exception {
        String script = """
        /** DataSonnet
        version=2.0
        output application/json
        input payload application/xml
        */
        local _num(v) = if v == null then null else if std.isNumber(v) then v else std.parseJson(std.toString(v));
        {
          orderId: payload.Order["@id"],
          total: _num(payload.Order.Total["$"]),
          customerName: payload.Order.Customer.Name["$"]
        }
        """;
        String xml = "<Order id=\"123\"><Total>50.00</Total><Customer><Name>Acme</Name></Customer></Order>";

        MapperPreviewResponseDTO resp = service.preview(new MapperPreviewRequestDTO(script, xml, "application/xml", "application/json"));

        assertThat(resp.error()).isNull();
        assertThat(resp.executionTimeMs()).isGreaterThanOrEqualTo(0);
        JsonNode json = objectMapper.readTree(resp.output());
        assertThat(json.get("orderId").asText()).isEqualTo("123");
        assertThat(json.get("total").asDouble()).isEqualTo(50.0);
        assertThat(json.get("customerName").asText()).isEqualTo("Acme");
    }

    @Test
    void xmlSingleAndMultiElementArrayLoopsWithEnsureArrayHelper() throws Exception {
        String script = """
        /** DataSonnet
        version=2.0
        output application/json
        input payload application/xml
        */
        local _arr(v) = if v == null then [] else if std.isArray(v) then v else [v];
        local _num(v) = if v == null then null else if std.isNumber(v) then v else std.parseJson(std.toString(v));
        {
          orderId: payload.Order["@id"],
          lines: [
            {
              code: item.Sku["$"],
              quantity: _num(item.Qty["$"])
            }
            for item in _arr(payload.Order.Items.Item)
          ]
        }
        """;

        // 1-item XML (BadgerFish parses Item as object, _arr wraps into 1-element array)
        String singleXml = "<Order id=\"1\"><Items><Item><Sku>A1</Sku><Qty>2</Qty></Item></Items></Order>";
        MapperPreviewResponseDTO singleResp = service.preview(
            new MapperPreviewRequestDTO(script, singleXml, "application/xml", "application/json")
        );
        assertThat(singleResp.error()).isNull();
        JsonNode singleJson = objectMapper.readTree(singleResp.output());
        assertThat(singleJson.get("lines")).hasSize(1);
        assertThat(singleJson.get("lines").get(0).get("code").asText()).isEqualTo("A1");
        assertThat(singleJson.get("lines").get(0).get("quantity").asInt()).isEqualTo(2);

        // 2-item XML
        String multiXml =
            "<Order id=\"2\"><Items><Item><Sku>A1</Sku><Qty>2</Qty></Item><Item><Sku>B2</Sku><Qty>5</Qty></Item></Items></Order>";
        MapperPreviewResponseDTO multiResp = service.preview(
            new MapperPreviewRequestDTO(script, multiXml, "application/xml", "application/json")
        );
        assertThat(multiResp.error()).isNull();
        JsonNode multiJson = objectMapper.readTree(multiResp.output());
        assertThat(multiJson.get("lines")).hasSize(2);
        assertThat(multiJson.get("lines").get(1).get("code").asText()).isEqualTo("B2");
    }

    @Test
    void jsonToXmlWithNamespacesAttributesAndText() {
        String script = """
        /** DataSonnet
        version=2.0
        output application/xml
        input payload application/json
        */
        {
          "ns1:OrderOut": {
            "@xmlns": {
              ns1: "http://example.com/order"
            },
            "@id": payload.orderId,
            "ns1:Total": {
              "$": std.toString(payload.total)
            }
          }
        }
        """;
        String json = "{\"orderId\":\"123\",\"total\":50}";

        MapperPreviewResponseDTO resp = service.preview(new MapperPreviewRequestDTO(script, json, "application/json", "application/xml"));

        assertThat(resp.error()).isNull();
        assertThat(resp.output()).contains("xmlns:ns1=\"http://example.com/order\"");
        assertThat(resp.output()).contains("id=\"123\"");
        assertThat(resp.output()).contains("<ns1:Total>50</ns1:Total>");
    }

    @Test
    void csvToJsonWithConcatMathConditionalAndDateFormat() throws Exception {
        String script = """
        /** DataSonnet
        version=2.0
        output application/json
        input payload application/csv
        */
        local _num(v) = if v == null then null else if std.isNumber(v) then v else std.parseJson(std.toString(v));
        {
          rows: [
            {
              label: std.join("-", [std.toString(row.sku), std.toString(row.name)]),
              [if _num(row.qty) > 0 then "total"]: _num(row.price) * _num(row.qty),
              day: ds.zoneddatetime.format(ds.datetime.parse(row.ts, "yyyy-MM-dd'T'HH:mm:ss'Z'").toISO(), "yyyy-MM-dd")
            }
            for row in payload
          ]
        }
        """;
        String csv = "sku,name,price,qty,ts\nA1,Widget,10.5,2,2026-01-15T10:00:00Z\nB2,Free,5,0,2026-01-16T08:30:00Z";

        MapperPreviewResponseDTO resp = service.preview(new MapperPreviewRequestDTO(script, csv, "application/csv", "application/json"));

        assertThat(resp.error()).isNull();
        JsonNode json = objectMapper.readTree(resp.output());
        assertThat(json.get("rows").get(0).get("label").asText()).isEqualTo("A1-Widget");
        assertThat(json.get("rows").get(0).get("total").asDouble()).isEqualTo(21.0);
        assertThat(json.get("rows").get(0).get("day").asText()).isEqualTo("2026-01-15");
        assertThat(json.get("rows").get(1).has("total")).isFalse();
    }

    @Test
    void yamlToJson() throws Exception {
        String script = """
        /** DataSonnet
        version=2.0
        output application/json
        input payload application/x-yaml
        */
        {
          id: payload.orderId,
          total: payload.total
        }
        """;
        String yaml = "orderId: ORD-9\ntotal: 42.5\n";

        MapperPreviewResponseDTO resp = service.preview(new MapperPreviewRequestDTO(script, yaml, "application/yaml", "application/json"));

        assertThat(resp.error()).isNull();
        JsonNode json = objectMapper.readTree(resp.output());
        assertThat(json.get("id").asText()).isEqualTo("ORD-9");
        assertThat(json.get("total").asDouble()).isEqualTo(42.5);
    }

    @Test
    void invalidScriptReturnsStructuredErrorWithoutThrowing() {
        MapperPreviewResponseDTO resp = service.preview(
            new MapperPreviewRequestDTO("{ broken: ", "{}", "application/json", "application/json")
        );

        assertThat(resp.output()).isNull();
        assertThat(resp.error()).isNotBlank();
    }
}
