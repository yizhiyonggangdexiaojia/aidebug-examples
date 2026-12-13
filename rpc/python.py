#!/usr/bin/env python3
"""在电脑上运行：python rpc/python.py --serial SERIAL [--attach]。"""
import argparse
from pathlib import Path
import threading

from aidebug import Session

PACKAGE = "dev.aidebug.examples.demo"
SCRIPT = Path(__file__).resolve().with_name("agent.js")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True)
    parser.add_argument("--attach", action="store_true")
    args = parser.parse_args()
    message_received = threading.Event()

    def on_message(message, data):
        if message.get("type") == "error":
            print("Script error:", message)
        elif message.get("type") == "send":
            print("Message:", message["payload"])
            payload = message["payload"]
            if isinstance(payload, dict) and payload.get("example") == "rpc-message":
                message_received.set()

    with Session(serial=args.serial, package=PACKAGE,
                 mode="attach" if args.attach else "spawn") as session:
        info = session.open()
        print("Session:", info["pid"], info["state"])
        script = session.create_script(SCRIPT.read_text(encoding="utf-8"), "rpc-example")
        script.on("message", on_message)
        script.load()
        if session.state == "paused":
            session.resume()
        value = script.exports_sync.add(7, 5)
        assert value == 12, value
        assert script.exports_sync.echo("hello") == "hello"
        assert script.exports_sync.pid() == session.pid
        script.exports_sync.emit()
        if not message_received.wait(5):
            raise RuntimeError("RPC message was not received")
        print("add(7, 5) =", value)
        script.unload()
        script.remove()
        print("RPC round-trip complete")


if __name__ == "__main__":
    main()
