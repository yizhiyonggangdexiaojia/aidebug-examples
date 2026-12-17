#!/usr/bin/env python3
"""在电脑上运行：python example/rpc/python.py --serial SERIAL。"""
import argparse
from pathlib import Path
import threading

from aidebug import Session

PACKAGE = "dev.aidebug.examples.demo"
SCRIPT = Path(__file__).resolve().with_name("agent.js")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True)
    parser.add_argument("--mode", choices=("spawn", "attach", "reuse"), default="spawn",
                        help="默认 spawn：启动并暂停目标，加载脚本后放行")
    parser.add_argument("-v", "--verbose", action="store_true",
                        help="显示 SDK 启动和连接日志")
    args = parser.parse_args()
    message_received = threading.Event()

    def on_message(message, data):
        if message.get("type") == "error":
            print("Script error:", message)
        elif message.get("type") == "log":
            print("Log:", message["message"])
            if message["message"] == "rpc-message " + str(session.pid):
                message_received.set()

    with Session(serial=args.serial, package=PACKAGE, mode=args.mode,
                 verbose=args.verbose) as session:
        info = session.open()
        print("Session:", info["pid"], info["state"])
        script = session.create_script(SCRIPT.read_text(encoding="utf-8"), "rpc-example")
        script.on("message", on_message)
        script.load()
        if session.state == "paused":
            info = session.resume()
            print("Resumed:", info["pid"], info["state"])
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
