import json
import re
from http.server import BaseHTTPRequestHandler, HTTPServer

SUPERSET = {
    "company": {
        "name": "Fixture Labs",
        "industry": "Software",
        "sizeBand": "11-50",
        "location": "Remote",
        "description": "E2E fixture company used by the verification hardening story.",
        "website": "https://fixture.test",
    },
    "contact": {"name": "E2E Contact", "title": "CTO", "email": "contact@fixture.test"},
    "notes": "E2E mock enrichment note produced by the local mock model server.",
    "citations": [{"claim": "fixture claim", "sourceUrl": "https://fixture.test/claim"}],
    "score": 88,
    "rationale": "E2E mock rationale: strong fit for the campaign.",
    "tags": ["e2e", "mock"],
    "disqualifiers": [],
    "subject": "Quick question for your team",
    "body": "Hi there — this is the E2E mock outreach body, long enough to satisfy every schema constraint.",
    "label": "interested",
    "reason": "E2E mock classification reason.",
}


class Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, payload: dict) -> None:
        data = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("Content-Length", "0") or "0")
        raw = self.rfile.read(length) if length else b"{}"
        try:
            req = json.loads(raw)
        except json.JSONDecodeError:
            req = {}
        print(f"[mock-ai] {self.path} model={req.get('model')}", flush=True)

        if self.path.endswith("/v1/messages"):
            self._send(
                200,
                {
                    "id": "msg_mock_e2e",
                    "type": "message",
                    "role": "assistant",
                    "model": req.get("model", "mock"),
                    "content": [{"type": "text", "text": json.dumps(SUPERSET)}],
                    "stop_reason": "end_turn",
                    "usage": {"input_tokens": 120, "output_tokens": 90},
                },
            )
            return
        if self.path.endswith("/chat/completions"):
            self._send(
                200,
                {
                    "id": "chatcmpl-mock-e2e",
                    "object": "chat.completion",
                    "choices": [
                        {"index": 0, "message": {"role": "assistant", "content": json.dumps(SUPERSET)}, "finish_reason": "stop"}
                    ],
                    "usage": {"prompt_tokens": 120, "completion_tokens": 90},
                },
            )
            return
        self._send(404, {"error": f"unknown path {self.path}"})

    def log_message(self, fmt, *args):
        return


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", 19000), Handler).serve_forever()
