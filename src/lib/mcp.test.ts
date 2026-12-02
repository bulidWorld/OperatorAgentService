import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import Ajv from "ajv";

test("Pod MCP tools follow their advertised output schemas", async (t) => {
  const token = "pod-details-regression-test-token";
  const namespace = "langfuse";
  const pod = "web-0";
  const podDetails = {
    apiVersion: "v1",
    kind: "Pod",
    metadata: { namespace, name: pod, uid: "pod-uid" },
    spec: { containers: [{ name: "web", image: "nginx" }] },
    status: { phase: "Running" },
  };

  const podPath = `/api/v1/pods?fieldSelector=metadata.name%3D${pod}`;
  const originalEnv = process.env;
  process.env = {
    ...originalEnv,
    MCP_CALLERS_JSON: JSON.stringify([
      { callerId: "mcp-test", token, tools: ["mcp:read"] },
    ]),
    KUBERNETES_SERVICE_HOST: "kubernetes.test",
  };
  t.after(() => {
    process.env = originalEnv;
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  const readFile = fs.readFile;
  t.mock.method(fs, "readFile", (...args: Parameters<typeof readFile>) => {
    if (args[0] === "/var/run/secrets/kubernetes.io/serviceaccount/token")
      return Promise.resolve("test-service-account-token");
    if (args[0] === "/var/run/secrets/kubernetes.io/serviceaccount/ca.crt")
      return Promise.resolve(Buffer.from("test-ca"));
    return readFile(...args);
  });
  let items = [podDetails];
  const upstream = t.mock.method(
    https,
    "request",
    (options: https.RequestOptions, onResponse: (response: EventEmitter) => void) => {
      assert.equal(options.path, podPath);
      const request = new EventEmitter();
      return Object.assign(request, {
                /**
 * 执行 setTimeout 相关处理。
 * @returns 执行结果。
 */
                setTimeout() {},
                /**
 * 执行 end 相关处理。
 * @returns 执行结果。
 */
                end() {
          const response = Object.assign(new EventEmitter(), {
            statusCode: 200,
          });
          onResponse(response);
          const body = JSON.stringify({ items });
          response.emit("data", Buffer.from(body));
          response.emit("end");
        },
      });
    },
  );
  syncBuiltinESMExports();
  const { handleMcpRequest } = await import("./mcp/server");

    /**
 * 执行 send 相关处理。
 * @param method method 参数。
 * @param params params 参数。
 * @returns 执行结果。
 */
    async function send(method: string, params?: Record<string, unknown>) {
    const response = await handleMcpRequest(new Request("http://localhost/api/v1/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "mcp-protocol-version": "2025-11-25",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }));
    assert.equal(response.status, 200);
    const message = await response.json();
    assert.equal(message.error, undefined);
    return message.result;
  }

  const { tools } = await send("tools/list");
  const definition = tools.find((tool: { name: string }) => tool.name === "query_pod_details");
  assert.ok(definition?.outputSchema);
  assert.deepEqual(definition.inputSchema.required, ["pod"]);
  assert.equal(definition.inputSchema.properties.namespace, undefined);

  const result = await send("tools/call", {
    name: "query_pod_details",
    arguments: { pod },
  });
  assert.equal(upstream.mock.callCount(), 1);
  assert.equal(result.isError, false);
  assert.deepEqual(result.structuredContent, podDetails);
  assert.equal(new Ajv().validate(definition.outputSchema, result.structuredContent), true);
  assert.deepEqual(result.content, [{
    type: "resource",
    resource: {
      uri: `k8s:///namespaces/${namespace}/pods/${pod}`,
      mimeType: "application/json",
      text: JSON.stringify(podDetails),
    },
  }]);

  items = [];
  const failure = await send("tools/call", {
    name: "query_pod_details",
    arguments: { pod },
  });
  assert.equal(upstream.mock.callCount(), 2);
  assert.equal(failure.isError, false);
  assert.equal(failure.structuredContent.code, "POD_NOT_FOUND");
  assert.equal(typeof failure.structuredContent.errorMessage, "string");
  assert.deepEqual(failure.content, [{
    type: "text",
    text: JSON.stringify(failure.structuredContent),
  }]);

  items = [podDetails, { ...podDetails, metadata: { ...podDetails.metadata, namespace: "default" } }];
  const ambiguous = await send("tools/call", {
    name: "query_pod_details",
    arguments: { pod },
  });
  assert.equal(ambiguous.structuredContent.code, "INVALID_PARAMS");
  assert.match(ambiguous.structuredContent.errorMessage, /default、langfuse/);

  assert.equal(tools.some((tool: { name: string }) => tool.name === "query_pod_logs"), false);
});
