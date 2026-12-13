"""Run against a local production build in a fresh Chromium context.
Usage: python scripts/check-gallery.py http://localhost:3000
Prerequisites: Playwright, Pillow, ffmpeg with libvpx-vp9 and Chromium.
"""
import base64
import io
import shutil
import subprocess
import sys
from urllib.parse import urlparse

from PIL import Image
from playwright.sync_api import sync_playwright


def tab(context, url):
    page = context.new_page()
    page.set_default_timeout(15000)
    page.on("pageerror", lambda err: print("page error", err))
    page.goto(url)
    page.wait_for_function("""document.querySelector('#__nuxt').__vue_app__
      ?.config.globalProperties.$pinia?._s.get('filesystem')?.isRestored""")
    page.evaluate("""async () => {
      const g = document.querySelector('#__nuxt').__vue_app__.config.globalProperties
      window.stores = g.$pinia._s
      window.d = stores.get('desktop')
      window.fs = stores.get('filesystem')
      window.launch = (id, args) => d.openWindow(d.apps.find(a => a.id === id), { args })
      window.ref = path => ({ mountId: 'txunos-default', path })
      window.read = async key => {
        const db = await new Promise(resolve => {
          const req = indexedDB.open('txunos-app-storage')
          req.onsuccess = () => resolve(req.result)
        })
        const req = db.transaction('records').objectStore('records').get(key)
        return new Promise(resolve => {
          req.onsuccess = () => { db.close(); resolve(req.result?.value) }
        })
      }
      await g.$i18n.setLocale('en')
      d.setLocale('en')
    }""")
    return page


def reset_checks(context, url):
    owner = tab(context, url)
    owner.evaluate("launch('settings', {tab:'default-apps'})")
    owner.locator('.manager nav').get_by_text('Apps', exact=True).click()
    owner.locator('.manager .entry').filter(has_text='Gallery').click()
    peer = tab(context, url)
    peer.evaluate("""() => {
      window.win = launch('gallery')
      d.registerCloseGuard(win, () => new Promise(resolve => { window.reply = resolve }))
    }""")
    key = '["gallery","data"]:rfile-dialog:recent-directory:gallery'
    peer.wait_for_function("stores.has('file-dialog')")
    peer.evaluate("stores.get('file-dialog').remember('gallery', ref('/Pictures'))")
    assert peer.evaluate("read", key)["path"] == "/Pictures"

    def start():
        owner.bring_to_front()
        owner.locator('.manager').get_by_text('Delete data', exact=True).click()
        owner.locator('button[type=submit]:visible').last.click()
        peer.wait_for_function("typeof window.reply === 'function'", polling=50)

    start()
    late = tab(context, url)
    assert late.evaluate("""() => {
      try { launch('gallery'); return false } catch { return !!launch('calculator') }
    }""")
    late.evaluate("launch('text-editor')")
    late.wait_for_function("stores.has('file-dialog')")
    late.evaluate("stores.get('file-dialog').remember('gallery', ref('/Videos'))")
    assert peer.evaluate("read", key)["path"] == "/Pictures"
    peer.evaluate("reply(false); window.reply = undefined")
    owner.bring_to_front()
    owner.get_by_text("Deletion cancelled", exact=True).wait_for()
    owner.locator('button[type=submit]:visible').last.click()
    assert peer.evaluate("read", key)["path"] == "/Pictures"
    start()
    owner.close()
    late.wait_for_function("""() => {
      try { window.reopened = launch('gallery'); return true } catch { return false }
    }""")
    peer.evaluate("reply(false); window.reply = undefined")
    assert peer.evaluate("read", key)["path"] == "/Pictures"
    owner = tab(context, url)
    owner.evaluate("launch('settings', {tab:'default-apps'})")
    owner.locator('.manager nav').get_by_text('Apps', exact=True).click()
    owner.locator('.manager .entry').filter(has_text='Gallery').click()
    start()
    peer.evaluate("reply(true)")
    owner.wait_for_function("!localStorage.getItem('txun:reset:gallery')")
    assert not owner.evaluate("read", key)
    for page in (peer, late):
        assert not page.evaluate("d.windows.some(w => w.appId === 'gallery')")
        page.close()
    owner.close()
    print("reset: late tab, blocked write, cancellation, owner loss, recovery and commit passed")


def editor_checks(context, url):
    owner = tab(context, url)
    owner.evaluate("launch('settings', {tab:'default-apps'})")
    owner.locator('.manager nav').get_by_text('Apps', exact=True).click()
    owner.locator('.manager .entry').filter(has_text='Text Editor').click()
    peer = tab(context, url)
    peer.evaluate("""async () => {
      await fs.writeFile(ref('/original.txt'), new Blob(['original']))
      window.count = async () => {
        const db = await new Promise(resolve => {
          const r = indexedDB.open('txunos-app-storage')
          r.onsuccess = () => resolve(r.result)
        })
        const r = db.transaction('records').objectStore('records').getAllKeys()
        return new Promise(resolve => {
          r.onsuccess = () => { db.close(); resolve(r.result.filter(k => k.startsWith('["text-editor","data"]:'))) }
        })
      }
    }""")

    def start():
        owner.bring_to_front()
        owner.locator('.manager').get_by_text('Delete data', exact=True).click()
        owner.locator('button[type=submit]:visible').last.click()

    def opened(draft):
        peer.bring_to_front()
        peer.evaluate("""content => d.openWindow(d.apps.find(a => a.id === 'text-editor'),
          {args:{content, filename:'kept.txt'}}, true)""", draft)
        peer.locator(".cm-content").last.wait_for()
        peer.wait_for_function("async () => (await count()).some(k => k.includes('session:'))")

    def completed():
        peer.wait_for_function("!d.windows.some(w => w.appId === 'text-editor') && !localStorage.getItem('txun:reset:text-editor')", polling=60)
        assert peer.evaluate("count()") == []

    def refused():
        owner.bring_to_front()
        owner.get_by_text("Deletion cancelled", exact=True).wait_for()
        owner.locator('button[type=submit]:visible').last.click()
        assert peer.evaluate("d.windows.filter(w => w.appId === 'text-editor').length") == 2
        assert peer.evaluate("count()")

    def choose(choice):
        peer.wait_for_function("localStorage.getItem('txun:reset:text-editor')?.startsWith('prepare:')", polling=50)
        peer.bring_to_front()
        peer.locator('[data-dialog-id]').get_by_text(choice, exact=True).last.click()

    opened("")
    start()
    completed()
    print("clean checkpoint and reset passed")
    opened("keep this")
    opened("")
    start()
    peer.wait_for_function("localStorage.getItem('txun:reset:text-editor')?.startsWith('prepare:')", polling=50)
    late = tab(context, url)
    rejected = "() => { try { launch('text-editor'); return false } catch { return true } }"
    assert late.evaluate(rejected)
    choose('Cancel')
    refused()
    start()
    choose('Save')
    peer.evaluate("""() => {
      const write = FileSystemFileHandle.prototype.createWritable
      FileSystemFileHandle.prototype.createWritable = function (...args) {
        if (this.name === 'kept.txt') {
          FileSystemFileHandle.prototype.createWritable = write
          throw new DOMException('full', 'QuotaExceededError')
        }
        return write.apply(this, args)
      }
    }""")
    peer.locator('form.file-dialog button[type=submit]').click()
    refused()
    print("cancel and save failure retained both editors and session")
    owner.evaluate("""() => {
      const remove = FileSystemDirectoryHandle.prototype.removeEntry
      FileSystemDirectoryHandle.prototype.removeEntry = async function (...args) {
        if (this.name === 'txunos-app-storage') {
          FileSystemDirectoryHandle.prototype.removeEntry = remove
          await new Promise(resolve => { window.finishDeletion = resolve })
        }
        return remove.apply(this, args)
      }
    }""")
    start()
    choose('Save')
    peer.locator('form.file-dialog button[type=submit]').click()
    owner.wait_for_function("!!window.finishDeletion", polling=50)
    assert late.evaluate(rejected)
    peer.evaluate("stores.get('file-dialog').remember('text-editor', ref('/Videos'))")
    assert peer.evaluate('read', '["text-editor","data"]:rfile-dialog:recent-directory:text-editor') != {'mountId': 'txunos-default', 'path': '/Videos'}
    owner.evaluate("finishDeletion()")
    completed()
    opened("discard this")
    start()
    choose('Discard Changes')
    completed()
    assert peer.evaluate("fs.readTextFile(ref('/kept.txt'))") == "keep this"
    assert peer.evaluate("fs.readTextFile(ref('/original.txt'))") == "original"
    print("save, discard, both launch gates, retained files and relaunch passed")
    for page in (late, peer, owner):
        page.close()


def fixtures():
    def photo(size, date=None):
        buf = io.BytesIO()
        exif = Image.Exif()
        if date:
            exif[34665] = {36867: date}
        Image.new("RGB", size, "#5a92cb").save(buf, "JPEG", exif=exif)
        return buf.getvalue()

    clip = subprocess.check_output([
        "ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=3840x2160:r=3",
        "-frames:v", "3", "-c:v", "libvpx-vp9", "-threads", "2", "-speed", "8",
        "-deadline", "realtime", "-f", "webm", "pipe:1"
    ])
    files = {"hidden.jpg": photo((4000, 3000), "2015:04:12 09:30:00"),
             "clip.webm": clip, "broken.jpg": b"not an image",
             "huge.jpg": photo((8000, 6000)), "large.jpg": photo((6000, 4000)),
             "small.jpg": photo((400, 200))}
    return {name: base64.b64encode(data).decode() for name, data in files.items()}


def media_checks(context, url):
    p = tab(context, url)
    p.evaluate("""async files => {
      for (const [name, data] of Object.entries(files)) {
        const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))])
        await fs.writeFile(ref('/Pictures/' + name), blob)
      }
      const small = await fs.readFileBlob(ref('/Pictures/small.jpg'))
      for (let i = 0; i < 96; i++) await fs.writeFile(ref('/Pictures/test-' + i + '.jpg'), small)
      window.gallery = launch('gallery')
    }""", fixtures())
    p.wait_for_function("document.querySelector('.gallery footer')?.innerText.includes('102')")
    p.locator(".gallery header").get_by_text("Filters", exact=True).click()
    assert p.locator(".tile", has_text="hidden.jpg").count() == 0
    mp = p.get_by_placeholder("Min MP")
    mp.fill("8")
    p.locator(".gallery footer [role=status]").wait_for()
    p.evaluate("d.minimizeWindow(gallery)")
    mp_count = p.evaluate("document.querySelector('.gallery footer')?.innerText")
    p.evaluate("d.restoreWindow(gallery)")
    p.locator(".gallery .search").fill("hidden")
    p.locator(".tile", has_text="hidden.jpg").wait_for()
    p.locator(".gallery .search").fill("")
    p.locator(".tile", has_text="clip.webm").wait_for()
    p.wait_for_function("!document.querySelector('.gallery footer [role=status]')")
    assert "Analysis failed" in p.locator(".gallery footer").inner_text()
    assert p.locator(".tile").count() == 4
    p.locator(".tile", has_text="large.jpg").locator("img").wait_for()
    assert not p.locator(".tile", has_text="huge.jpg").locator("img").count()
    mp.fill("")
    p.locator(".gallery input[type=date]").last.fill("2015-04-13")
    p.wait_for_function("document.querySelectorAll('.tile').length === 1")
    assert "hidden.jpg" in p.locator(".tile").inner_text()
    print("unseen photo, EXIF, 4K, invalid and oversized headers, pause and resume passed", mp_count)
    p.locator(".tile", has_text="hidden.jpg").click()
    p.locator(".actions").get_by_text("★", exact=True).click()
    p.locator(".viewer header button").first.click()
    p.locator(".tile b").first.wait_for()
    p.locator(".gallery input[type=date]").last.fill("")
    label_key = '["gallery","data"]:rlabel:["txunos-default","/Pictures/hidden.jpg"]'
    assert p.evaluate("read", label_key)["favorite"]
    # Simulate a move with no TxunOS file notification.
    p.evaluate("""async () => {
      const root = await navigator.storage.getDirectory()
      const os = await root.getDirectoryHandle('txunos-filesystem')
      const drives = await os.getDirectoryHandle('drives')
      const drive = await drives.getDirectoryHandle('txunos-default')
      const pics = await drive.getDirectoryHandle('Pictures')
      const old = await pics.getFileHandle('hidden.jpg')
      const dest = await drive.getFileHandle('found.jpg', { create: true })
      const writer = await dest.createWritable()
      await writer.write(await old.getFile())
      await writer.close()
      await pics.removeEntry('hidden.jpg')
      window.settings = launch('settings', {tab:'default-apps'})
    }""")
    p.locator('.manager nav').get_by_text('Apps', exact=True).click()
    p.locator('.manager .entry').filter(has_text='Gallery').click()
    p.locator('.manager').get_by_text('Clear cache', exact=True).click()
    p.locator('button[type=submit]:visible').last.click()
    p.wait_for_function("!document.querySelector('button[type=submit]')")
    p.evaluate("d.closeWindow(settings)")
    p.locator(".gallery .search").fill("hidden.jpg")
    p.locator(".tile", has_text="Missing file").click()
    p.locator(".actions").get_by_text("Relink", exact=True).click()
    p.locator("form.file-dialog").get_by_text("found.jpg", exact=True).first.dblclick()
    p.wait_for_function("!document.querySelector('form.file-dialog')")
    p.wait_for_function("async k => !(await read(k))", arg=label_key)
    new_key = label_key.replace("/Pictures/hidden.jpg", "/found.jpg")
    assert p.evaluate("read", new_key)["favorite"]
    print("external move, eviction and relink passed")
    p.evaluate("""() => {
      window.files = launch('file-manager', ref('/Pictures'))
      const editor = launch('text-editor')
      void stores.get('file-dialog').request(editor, {kind:'open-file',options:{initialDirectory:ref('/Pictures')}})
    }""")
    p.locator("form.file-dialog .media-thumbnail img").first.wait_for()
    p.wait_for_function("document.querySelectorAll('.media-thumbnail img').length > 5")
    print("Gallery, Files and picker", p.evaluate("d.windows.map(w => w.appId)"))
    p.close()


if __name__ == "__main__":
    base = sys.argv[1]
    if urlparse(base).hostname not in {"localhost", "127.0.0.1"}:
        raise ValueError("Use a local production build")
    with sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=shutil.which("chromium"))
        context = browser.new_context(viewport={"width": 1360, "height": 890})
        editor_checks(context, base)
        reset_checks(context, base)
        media_checks(context, base)
        browser.close()
