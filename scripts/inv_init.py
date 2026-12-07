INIT = r"""
(() => {
  let css2; const css = `
  #tr-cap{position:fixed;left:0;right:0;top:0;min-height:112px;box-sizing:border-box;z-index:99999;display:flex;flex-direction:column;justify-content:center;
    background:#0D403C;color:#fff;padding:14px 36px;font:500 24px/1.3 Inter,system-ui,sans-serif;
    box-shadow:0 4px 18px rgba(0,0,0,.2);transition:opacity .35s;opacity:0;pointer-events:none}
  #tr-cap .k{display:block;font:700 16px/1 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#F2C14E;margin-bottom:7px}
  #tr-cur{position:fixed;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:rgba(232,87,63,.35);border:2px solid #E8573F;
    z-index:100000;pointer-events:none;transition:transform .12s;left:-50px;top:-50px}
  #tr-cur.down{transform:scale(.7);background:rgba(232,87,63,.7)}
  #tr-full{position:fixed;inset:0;z-index:99998;background:#0F4F4B;color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 80px;
    font-family:Inter,system-ui,sans-serif;transition:opacity .5s;opacity:0;pointer-events:none}
  #tr-full h1{font-size:60px;margin:0 0 16px;line-height:1.1;color:#fff !important} #tr-full p{font-size:28px;margin:6px 0;color:#DDEFEC}
  #tr-full .brand{color:#F2C14E;font-weight:700;letter-spacing:.06em;text-transform:uppercase;font-size:20px;margin-bottom:22px}
  #tr-full table{border-collapse:collapse;margin-top:18px;font-size:27px} #tr-full td{padding:10px 26px 10px 0;border-bottom:1px solid rgba(255,255,255,.2)}
  #tr-prompt{position:fixed;top:190px;left:50%;transform:translateX(-50%);z-index:99999;background:#fff;color:#1F2A30;border-radius:12px;
    box-shadow:0 12px 40px rgba(0,0,0,.3);padding:20px 24px;width:520px;font:19px/1.4 Inter,system-ui,sans-serif;opacity:0;transition:opacity .25s;pointer-events:none}
  #tr-prompt .v{margin-top:10px;border:2px solid #0F5E5A;border-radius:8px;padding:9px 12px;font-size:21px;min-height:26px}
  #tr-prompt .b{margin-top:14px;text-align:right}#tr-prompt .b span{background:#0F5E5A;color:#fff;border-radius:8px;padding:7px 18px;font-weight:600}`;
  css2 = '.topbar,.footer{display:none!important} body{padding-top:120px!important} #root{zoom:.8}';
  const add = () => {
    if (document.getElementById('tr-cap')) return;
    const s = document.createElement('style'); s.textContent = css + css2; document.head.appendChild(s);
    for (const id of ['tr-cap', 'tr-cur', 'tr-full', 'tr-prompt']) { const d = document.createElement('div'); d.id = id; document.body.appendChild(d); }
    const c = document.getElementById('tr-cur');
    addEventListener('mousemove', e => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px' }, true);
    addEventListener('mousedown', () => c.classList.add('down'), true);
    addEventListener('mouseup', () => c.classList.remove('down'), true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
  window.trCap = (k, t) => { add(); const e = document.getElementById('tr-cap'); if (!t) { e.style.opacity = 0; return }
    e.innerHTML = (k ? `<span class="k">${k}</span>` : '') + `<div>${t}</div>`; e.style.opacity = 1 };
  window.trFull = (html) => { add(); const e = document.getElementById('tr-full'); const c = document.getElementById('tr-cur'); if (!html) { e.style.opacity = 0; c.style.display = ''; return } c.style.display = 'none'; e.innerHTML = html; e.style.opacity = 1 };
  window.trPrompt = (q, v) => { add(); const e = document.getElementById('tr-prompt'); if (!q) { e.style.opacity = 0; return }
    e.innerHTML = `<div>${q}</div><div class="v">${v}</div><div class="b"><span>OK</span></div>`; e.style.opacity = 1 };
})();
"""
