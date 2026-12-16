import { describe, expect, it } from "vite-plus/test";

import {
  encodeRpcAck,
  encodeRpcRequest,
  parseRpcFrames,
  parseRpcFramesResult,
} from "../src/protocol.ts";

describe("frontend-kit protocol", () => {
  it("encodes a Request frame as Effect RPC JSON", () => {
    const encoded = encodeRpcRequest("7", "orchestration.subscribeThread", {
      threadId: "thread-1",
      acceptTextDeltas: true,
    });
    expect(JSON.parse(encoded)).toEqual({
      _tag: "Request",
      id: "7",
      tag: "orchestration.subscribeThread",
      payload: { threadId: "thread-1", acceptTextDeltas: true },
      headers: [],
    });
  });

  it("parses Chunk, Exit, Request and arrays of frames", () => {
    const frames = parseRpcFrames(
      JSON.stringify([
        {
          _tag: "Chunk",
          requestId: "1",
          values: [{ kind: "synchronized" }, { kind: "text-delta" }],
        },
        {
          _tag: "Exit",
          requestId: "1",
          exit: { _tag: "Success", value: { ok: true } },
        },
        {
          _tag: "Exit",
          requestId: "2",
          exit: {
            _tag: "Failure",
            cause: [{ _tag: "Fail", error: { _tag: "OrchestrationV2GetThreadProjectionError" } }],
          },
        },
        {
          _tag: "Request",
          id: 3,
          tag: "server.probe",
          payload: {},
          headers: [["x-test", "1"]],
        },
        { _tag: "Pong" },
        { _tag: "UnknownFutureFrame" },
      ]),
    );
    expect(frames).toHaveLength(5);
    expect(frames[0]).toEqual({
      _tag: "Chunk",
      requestId: "1",
      values: [{ kind: "synchronized" }, { kind: "text-delta" }],
    });
    expect(frames[1]).toEqual({
      _tag: "Exit",
      requestId: "1",
      exit: { _tag: "Success", value: { ok: true } },
    });
    expect(frames[2]).toMatchObject({
      _tag: "Exit",
      requestId: "2",
      exit: {
        _tag: "Failure",
        cause: [{ _tag: "Fail", error: { _tag: "OrchestrationV2GetThreadProjectionError" } }],
      },
    });
    expect(frames[3]).toMatchObject({
      _tag: "Request",
      id: 3,
      tag: "server.probe",
      headers: [["x-test", "1"]],
    });
    expect(frames[4]).toEqual({ _tag: "Pong" });
  });

  it("tolerates a missing success value and malformed frames", () => {
    expect(parseRpcFrames('{"_tag":"Exit","requestId":"1","exit":{"_tag":"Success"}}')).toEqual([
      { _tag: "Exit", requestId: "1", exit: { _tag: "Success", value: undefined } },
    ]);
    expect(parseRpcFrames("not json")).toEqual([]);
    expect(parseRpcFrames("null")).toEqual([]);
    expect(parseRpcFrames(encodeRpcAck("1"))).toEqual([{ _tag: "Ack", requestId: "1" }]);
  });

  it("reports malformed frames while ignoring unknown future tags", () => {
    const invalidJson = parseRpcFramesResult("not json");
    expect(invalidJson.frames).toEqual([]);
    expect(invalidJson.issues).toHaveLength(1);

    const malformedChunk = parseRpcFramesResult('{"_tag":"Chunk","requestId":"1"}');
    expect(malformedChunk.frames).toEqual([]);
    expect(malformedChunk.issues).toHaveLength(1);

    const malformedRequest = parseRpcFramesResult('{"_tag":"Request","id":"1"}');
    expect(malformedRequest.frames).toEqual([]);
    expect(malformedRequest.issues).toHaveLength(1);

    const unknown = parseRpcFramesResult('{"_tag":"UnknownFutureFrame","extra":1}');
    expect(unknown.frames).toEqual([]);
    expect(unknown.issues).toEqual([]);
  });
});
