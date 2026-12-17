"""Exercise the unpacked extension and local LaunchHub API in real Chromium."""
import json
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SESSION = "fixture@example.test"
NOON = "https://noonlaunch.com"
FIND = "https://findasaas.com"
GOOGLE = "https://accounts.google.com"
IMAGE = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII="
NOON_FORM = """
<main>
<label>Website URL <input type="url"></label>
<label>Product name <input></label>
<label>Tagline <input></label>
<label>Description <textarea></textarea></label>
<label>Logo <input type="file"></label>
<fieldset><legend>Categories</legend><button aria-pressed="false" onclick="this.setAttribute('aria-pressed','true')">Developer Tools</button></fieldset>
<button onclick="document.querySelector('main').innerHTML=document.querySelector('#plans').innerHTML">Next</button>
</main>
<template id="plans">
<h2>Choose a launch plan</h2><button aria-pressed="false" onclick="this.setAttribute('aria-pressed','true')">Free</button>
<button onclick="document.querySelector('#review').hidden=false;this.remove()">Continue</button>
<div id="review" hidden><button onclick="document.querySelector('#dialog').showModal();this.remove()">Review</button></div>
<dialog id="dialog"><button onclick="document.body.innerHTML='<main>Your product has been submitted</main>'">Confirm launch</button></dialog>
</template>
"""
FIND_FORM = f"""
<main><h1>New listing</h1><form onsubmit="event.preventDefault();location.href='/dashboard/listings/fixture-id'">
<label for="name">Name</label><input id="name" required>
<input id="website" type="url"><textarea id="description"></textarea>
<div><h2>Tags</h2><input aria-label="Add a tag" placeholder="e.g. analytics"><button type="button" onclick="const i=this.previousElementSibling;const chip=document.createElement('span');chip.textContent=i.value;this.parentElement.append(chip);i.value=''">Add</button></div>
<div><label for="logo">Logo</label><div><button id="logo" type="button">Upload image or drag &amp; drop</button>
<input hidden type="file" onchange="preview(this,'logo')"></div></div>
<div><label for="coverImage">Cover image</label><div><button id="coverImage" type="button">Upload image or drag &amp; drop</button>
<input hidden type="file" onchange="preview(this,'coverImage')"></div></div>
<input id="metaTitle"><textarea id="metaDescription"></textarea>
<button type="submit" disabled id="save"><span><span>Create listing</span></span></button>
</form></main>
<script>
let done=0;
function preview(file,id){{
 const button=document.getElementById(id); button.disabled=true;
 file.value='';
 setTimeout(()=>{{
   const img=document.createElement('img');img.src='data:image/png;base64,{IMAGE}';
   button.parentElement.append(img);button.disabled=false;
   if (++done===2) document.getElementById('save').disabled=false;
 }},700);
}}
</script>
"""

def api(base, route, payload=None, token=None):
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"X-LaunchHub": "1", "Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    with urlopen(Request(base + route, data=data, headers=headers), timeout=10) as response:
        return json.load(response)


def respond_redirect(route, url):
    # Each simulated redirect is a document so Playwright routes every hop.
    return route.fulfill(content_type="text/html", body=f"<script>location.replace({json.dumps(url)})</script>")


def main():
    with tempfile.TemporaryDirectory(prefix="launchhub-browser-") as temporary:
        setup = """
import {createApp} from './server/app.mjs';
const app=await createApp({dataDir:process.argv[1]});
app.server.listen(0,'127.0.0.1',()=>console.log(app.server.address().port));
"""
        server = subprocess.Popen(
            ["node", "--input-type=module", "-e", setup, temporary + "/data"],
            cwd=ROOT, stdout=subprocess.PIPE, text=True
        )
        try:
            base = "http://127.0.0.1:" + str(int(server.stdout.readline()))
            fixtures(base, temporary)
        finally:
            server.terminate()
            server.wait(timeout=10)


def fixtures(base, temporary):
    with sync_playwright() as playwright:
        extension = ROOT / "extension" / "dist"
        browser = playwright.chromium.launch_persistent_context(
            temporary + "/chrome", executable_path=os.environ.get("LAUNCHHUB_TEST_CHROME") or playwright.chromium.executable_path,
            headless=True, ignore_default_args=["--disable-extensions"], args=["--no-sandbox", "--disable-dev-shm-usage",
                                f"--disable-extensions-except={extension}", f"--load-extension={extension}"]
        )
        state = api(base, "/api/state")
        token = state["bridgeToken"]
        recipes = {r["name"]: r for r in state["recipes"]}
        dashboard = browser.pages[0]
        dashboard.goto(base)
        dashboard.evaluate("""() => {window.responses=[];window.addEventListener('message', e=>{
          if (e.data?.source==='launchhub-extension') window.responses.push(e.data);
        });}""")

        def bridge(action, **params):
            dashboard.evaluate("d=>window.postMessage({source:'launchhub-dashboard',...d},location.origin)", {"type": action, **params})
            message = dashboard.wait_for_function(
                "()=>window.responses.shift() || null", timeout=10000
            ).json_value()
            assert message.get("ok"), message
            return message

        bridge("CONNECT", baseUrl=base, token=token)
        asset = api(base, "/api/assets", {"name": "fixture.png", "type": "image/png", "data": IMAGE})
        values = {
            "f001": "https://example.test/product?value=%2B", "f002": "Fixture",
            "f003": "Useful test product tagline", "f004": "First line\nSecond line",
            "f005": {"assetId": asset["id"]}, "noon_categories": ["Developer Tools"], "noon_plan": "Free"
        }

        def run(platform, data, mode):
            started = api(base, "/api/runs", {
                "recipeId": recipes[platform]["id"], "values": data, "signin": {
                    "mode": mode, "method": "existing" if mode == "session" else "google",
                    "email": "" if mode == "session" else SESSION
                }
            })["run"]
            bridge("RUN", runId=started["id"])
            return started["id"]

        def await_status(run_id, desired, timeout=30000):
            terminal = {"failed", "completed", "verified"}
            for _ in range(timeout//100):
                result = api(base, "/api/runs/" + run_id, token=token)
                if result["status"] in terminal or result["status"] == desired:
                    assert result["status"] == desired, (result["status"], result["lastError"], result["cursor"])
                    return result
                dashboard.wait_for_timeout(100)
            raise AssertionError((result["status"], result["cursor"], result.get("lastError")))

        def runner_idle():
            dashboard.wait_for_timeout(400)

        for scenario in ("session", "direct", "chooser", "consent", "signup", "challenge"):
            logged_in = scenario == "session"
            visits = []

            def site(route):
                nonlocal logged_in
                path = route.request.url.removeprefix(NOON)
                visits.append(path)
                if path == "/submit" and logged_in:
                    return route.fulfill(content_type="text/html", body=NOON_FORM)
                if path == "/finish":
                    logged_in = True
                    return respond_redirect(route, "/submit")
                if path == "/submit":
                    return respond_redirect(route, "/login")
                if path == "/login":
                    return route.fulfill(content_type="text/html", body='<a href="/auth/google">Continue with Google</a>')
                if path == "/auth/google":
                    target = {"direct": NOON+"/finish", "consent": GOOGLE+"/consent", "challenge": GOOGLE+"/challenge/pwd"}.get(scenario, GOOGLE+"/accountchooser")
                    return respond_redirect(route, target)
                return route.fulfill(content_type="text/html", body='<main><a href="/login">Login</a><a href="/submit">Submit product</a></main>')

            def google(route):
                path = route.request.url.removeprefix(GOOGLE)
                if path == "/challenge/pwd":
                    return route.fulfill(content_type="text/html", body=f'<h1>Verify it is you</h1><input type="password"><a href="{NOON}/finish">Complete fixture verification</a>')
                if path.startswith("/consent"):
                    return route.fulfill(content_type="text/html", body=f'<h1>Sign in to noonlaunch.com</h1><p>{SESSION} Google will share your name and email address.</p><button onclick="location.href=\'{NOON}/finish\'">Continue</button>')
                dest = GOOGLE+"/consent" if scenario == "signup" else NOON+"/finish"
                return route.fulfill(content_type="text/html", body=f'<h1>Choose an account</h1><p>Continue to noonlaunch.com</p><button data-identifier="other@example.test">Other</button><button data-identifier="{SESSION}" onclick="location.href=\'{dest}\'">{SESSION}</button>')

            browser.route(NOON + "/**", site)
            browser.route(GOOGLE + "/**", google)
            run_id = run("NoonLaunch", values, "session" if scenario == "session" else "signup" if scenario == "signup" else "login")
            if scenario == "challenge":
                paused = await_status(run_id, "paused")
                assert paused["pauseReason"] == "auth"
                tab = next(p for p in browser.pages if p.url.startswith(GOOGLE))
                tab.get_by_text("Complete fixture verification").click()
            finished = await_status(run_id, "completed")
            assert finished["cursor"] == 27
            assert visits.count("/auth/google") == (0 if scenario == "session" else 1)
            print("PASS NoonLaunch", scenario, flush=True)
            browser.unroute(NOON + "/**", site)
            browser.unroute(GOOGLE + "/**", google)
            runner_idle()

        browser.route(FIND + "/**", lambda route: route.fulfill(
            content_type="text/html", body=FIND_FORM if route.request.url.endswith("/new") else "<main><h1>Fixture listing</h1></main>"
        ))
        finished = await_status(run("FindASaaS", {
            "f001": "Fixture listing", "f002": "https://example.test", "f003": "Fixture description",
            "f005": {"assetId": asset["id"]}, "f006": {"assetId": asset["id"]},
            "f007": "SEO title", "findasaas_tag_1": "Tag with spaces"
        }, "session"), "verified")
        assert finished["resultUrl"].endswith("/fixture-id")
        uploads = [event for event in finished["events"] if event.get("details", {}).get("uploadPersistenceVerified")]
        assert len(uploads) == 2
        print("PASS FindASaaS asynchronous uploads and single Create listing", flush=True)

        page = browser.new_page()
        page.goto(FIND + "/dashboard/listings/new")
        source = (ROOT / "extension" / "src" / "dom.js").read_text().replace("export function", "function", 1)
        page.evaluate("()=>{" + source + "\nwindow.pageTask=pageTask;}")
        target = "findasaas=create-listing"
        state = page.evaluate("target=>pageTask({mode:'resolve',target,scroll:true})", target)
        assert state["tag"] == "button" and state["disabled"]
        page.evaluate("""() => {
          const button=document.querySelector('#save');
          button.disabled=false;
          const overlay=document.createElement('div');
          overlay.style='position:fixed;inset:0;z-index:500';
          document.body.append(overlay);
        }""")
        assert page.evaluate("target=>pageTask({mode:'resolve',target,scroll:true})", target)["covered"]
        assert page.evaluate("target=>pageTask({mode:'formValidation',target})", target)["invalid"] == ["name"]
        print("PASS FindASaaS actionable button, disabled state, overlay and native validation", flush=True)
        browser.close()


if __name__ == "__main__":
    main()
