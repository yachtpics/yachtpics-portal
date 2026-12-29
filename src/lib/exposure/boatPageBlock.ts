import { DIGEST_SRC, HONEYPOT_FIELD, SITE_API } from "./siteWeb";

/**
 * What WEBSITE_INQUIRY_ON_BOAT_PAGES adds to a boat page (siteTemplates.ts
 * boatPage): the "Ask about this boat" form and one view count per page view.
 * Plain ES5 in the page, no cookies, nothing kept in the browser.
 */

/** Without the script there is no form, only a line saying how else to reach the broker (never an address). */
export function askBlock(o: { hasGalleryLink: boolean; hasPhone: boolean }): string {
  const fallback = o.hasGalleryLink
    ? "Call or message the listing broker through the gallery link above."
    : o.hasPhone ? "Call the listing broker at the number above." : "";
  return `
      <div class="yp-ask" id="ypAsk">
        <h2>Ask about this boat</h2>
        <p id="ypAskOff">${fallback}</p>
        <form id="ypAskForm" hidden>
          <label>Name<input name="name" type="text" maxlength="120" autocomplete="name" required></label>
          <label>Email<input name="email" type="email" maxlength="160" autocomplete="email" required></label>
          <label>Phone <span>(optional)</span><input name="phone" type="tel" maxlength="40" autocomplete="tel"></label>
          <label class="yp-wide">Message<textarea name="message" rows="4" maxlength="2000" required></textarea></label>
          <div class="yp-hp" aria-hidden="true"><label>Leave this empty<input name="${HONEYPOT_FIELD}" type="text" tabindex="-1" autocomplete="off"></label></div>
          <div class="yp-wide"><button type="submit">Send to the listing broker</button></div>
        </form>
        <p id="ypAskNote" role="status" aria-live="polite"></p>
      </div>`;
}

export const ASK_CSS = `.yp-ask{border-top:1px solid var(--line);padding-top:28px;margin-top:28px;max-width:760px}
.yp-ask h2{font-size:24px;margin:0 0 14px}
.yp-ask p{color:var(--ink-soft);font-size:15px;line-height:1.6;margin:0}
.yp-ask form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.yp-ask form[hidden]{display:none}
.yp-ask label{display:block;font-size:13px;color:var(--ink-soft)}
.yp-ask input,.yp-ask textarea{display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:11px 12px;border:1px solid var(--line);border-radius:0;background:var(--white);color:var(--ink);font:inherit;font-size:16px}
.yp-ask textarea{resize:vertical}
.yp-ask input:focus,.yp-ask textarea:focus{outline:2px solid var(--gold);outline-offset:0}
.yp-ask .yp-wide{grid-column:1/-1}
.yp-ask .yp-hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.yp-ask button{padding:12px 22px;background:var(--ink);color:#fff;border:1px solid var(--ink);font:inherit;font-size:14px;font-weight:500;cursor:pointer}
.yp-ask button[disabled]{opacity:.6;cursor:default}
.yp-ask #ypAskNote:not(:empty){margin-top:14px;color:var(--ink)}
@media(max-width:700px){.yp-ask form{grid-template-columns:1fr}}
`;

/** page and slug are [A-Za-z0-9_-] by construction; JSON-quoted all the same. */
export function askScript(b: { page: string; slug: string }): string {
  const q = (v: string) => JSON.stringify(v).replace(/</g, "\\u003c");
  return `<script>
(function(){
  var API = ${q(SITE_API)}, page = ${q(b.page)}, slug = ${q(b.slug)}, opened = Date.now();
  if(!window.fetch) return;
  function post(path, body){
    return fetch(API + path, {method:'POST', mode:'cors', credentials:'omit', keepalive:true, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
  }
  // One view per page view. A click in the brokers' weekly email is already counted there.
  if(location.search.indexOf('src=${DIGEST_SRC}') < 0){
    var m = /^[a-z-]+:\\/\\/([^\\/:?#]+)/i.exec(document.referrer || '');
    post('/view', {page:page, slug:slug, ref:m ? m[1] : ''})['catch'](function(){});
  }
  var form = document.getElementById('ypAskForm'), off = document.getElementById('ypAskOff'), note = document.getElementById('ypAskNote');
  if(!form) return;
  form.hidden = false; off.hidden = true;
  var FAIL = 'Your message could not be sent. Please try again in a moment.';
  form.addEventListener('submit', function(e){
    e.preventDefault();
    var btn = form.querySelector('button'), body = {page:page, slug:slug, ms:Date.now() - opened};
    ['name','email','phone','message',${q(HONEYPOT_FIELD).replace(/"/g, "'")}].forEach(function(k){ body[k] = form.elements[k].value; });
    btn.disabled = true; note.textContent = 'Sending\\u2026';
    post('/inquire', body).then(function(r){
      return r.json().then(function(d){ return {ok:r.ok && d.ok === true, error:d.error}; });
    }).then(function(r){
      if(r.ok){ form.hidden = true; note.textContent = 'Thank you. Your message has been sent to the listing broker.'; }
      else { btn.disabled = false; note.textContent = r.error || FAIL; }
    })['catch'](function(){ btn.disabled = false; note.textContent = FAIL; });
  });
})();
</script>
`;
}
