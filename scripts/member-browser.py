"""Exercise the account UI in two isolated Chromium contexts against a temporary database.

Requires Python Playwright and Chromium. Run from the repository root.
Set CHROMIUM_PATH for a system executable and CAPTURE_DIR to capture the fixture UI.
"""
import os
import secrets
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


def main():
    with socket.socket() as port_probe:
        port_probe.bind(("127.0.0.1", 0))
        port = port_probe.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    with tempfile.TemporaryDirectory() as state:
        server = subprocess.Popen(["node", "server.js"], stdout=subprocess.DEVNULL, env={
            **os.environ, "PORT": str(port), "COMMUNITY_DB": str(Path(state) / "e2e.sqlite"),
            "NODE_ENV": "test", "COMMUNITY_ORIGIN": base
        })
        try:
            for _ in range(100):
                try:
                    with urlopen(base, timeout=1):
                        break
                except OSError:
                    time.sleep(.1)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
                contexts = [browser.new_context(viewport={"width": w, "height": h}, service_workers="block")
                            for w, h in [(1024, 800), (390, 844)]]
                pages = [ctx.new_page() for ctx in contexts]
                errors = []
                for page, handle in zip(pages, ["directory_editor", "community_reader"]):
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.goto(base + "/pages/profile.html")
                    expect(page.get_by_role("heading", name="Member access")).to_be_visible()
                    shots = os.environ.get("CAPTURE_DIR")
                    if shots and handle == "directory_editor":
                        page.screenshot(path=str(Path(shots) / "account-after.png"))
                    page.get_by_label("Handle", exact=True).fill(handle)
                    page.get_by_label("Password", exact=True).fill(secrets.token_urlsafe(24))
                    page.get_by_role("button", name="Create account").click()
                    expect(page.locator("#user-name")).to_have_text(handle)
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                    page.goto(base + "/pages/community.html")
                    expect(page.locator("#compose-message")).to_be_visible()
                author, reader = pages
                author.get_by_role("button", name="Create Post").click()
                author.get_by_label("Post content").fill("A community update for the browser check.")
                author.get_by_role("button", name="Post", exact=True).click()
                expect(author.locator(".post-card")).to_contain_text("@directory_editor")
                author.get_by_label("Recipient handle").fill("community_reader")
                author.locator("#message-input").fill("Private message from the browser check.")
                author.get_by_role("button", name="Send", exact=True).click()
                expect(author.locator(".message")).to_contain_text("To @community_reader")
                reader.get_by_role("button", name="Refresh inbox").click()
                expect(reader.locator(".message")).to_contain_text("From @directory_editor")
                assert reader.evaluate("document.documentElement.scrollWidth <= innerWidth")
                reader.goto(base + "/pages/profile.html")
                reader.get_by_role("button", name="Sign out").click()
                expect(reader.get_by_role("heading", name="Member access")).to_be_visible()
                assert reader.request.get(base + "/api/messages").status == 401
                assert not errors, errors
                browser.close()
            print("Browser checks passed at 1024x800 and 390x844.")
        finally:
            server.terminate()
            server.wait()


if __name__ == "__main__":
    main()
