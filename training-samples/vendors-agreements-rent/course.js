/* Treasure Route course player (SCORM 1.2). Content comes from window.COURSE in content.js.
   Pages are shown one at a time with a contents list; the last page is a scored knowledge check.
   Resumes at the last page, remembers visited pages, and reports score, pass/fail and time. */
(function () {
  var C = window.COURSE
  function findAPI(w) { for (var i = 0; w && i < 12; i++) { if (w.API) return w.API; if (w.parent === w) break; w = w.parent } return null }
  var api = findAPI(window)
  if (api) { try { api.LMSInitialize('') } catch (e) { api = null } }
  function get(k) { try { return api ? String(api.LMSGetValue(k) || '') : '' } catch (e) { return '' } }
  function set(k, v) { try { if (api) api.LMSSetValue(k, String(v)) } catch (e) {} }
  function commit() { try { if (api) api.LMSCommit('') } catch (e) {} }

  var started = Date.now(), finished = false
  var pages = C.pages.concat([{ title: 'Knowledge check', quiz: true }])
  var visited = {}
  try { var sd = JSON.parse(get('cmi.suspend_data') || '{}'); (sd.v || []).forEach(function (n) { visited[n] = 1 }) } catch (e) {}
  var status = get('cmi.core.lesson_status')
  var i = parseInt(get('cmi.core.lesson_location'), 10); if (isNaN(i) || i < 0 || i >= pages.length) i = 0
  if (!status || status === 'not attempted') set('cmi.core.lesson_status', 'incomplete')

  var $ = function (id) { return document.getElementById(id) }
  document.title = C.title
  $('ctitle').textContent = C.title

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) }

  function toc() {
    var h = ''
    pages.forEach(function (p, n) {
      var done = visited[n] ? '✓' : ''
      h += '<li><button type="button" data-n="' + n + '"' + (n === i ? ' aria-current="page"' : '') + '><span class="tick" aria-hidden="true">' + done + '</span><span>' +
        (n + 1) + '. ' + esc(p.title) + (done ? '<span class="sr"> (viewed)</span>' : '') + '</span></button></li>'
    })
    $('toc').innerHTML = h
    Array.prototype.forEach.call($('toc').querySelectorAll('button'), function (b) { b.onclick = function () { go(+b.getAttribute('data-n')) } })
  }

  function quizHtml() {
    var h = '<h1 id="ph" tabindex="-1">Knowledge check</h1><p class="lead">' + esc(C.quiz.intro) + '</p>'
    C.quiz.questions.forEach(function (q, n) {
      h += '<fieldset><legend>' + (n + 1) + '. ' + esc(q.q) + '</legend>'
      q.options.forEach(function (o, k) { h += '<label class="opt"><input type="radio" name="q' + n + '" value="' + k + '"> <span>' + esc(o) + '</span></label>' })
      h += '<p class="fb" id="fb' + n + '" aria-live="polite"></p></fieldset>'
    })
    return h + '<p class="result" id="result" role="status" aria-live="polite"></p>'
  }

  function show(focus) {
    var p = pages[i]
    visited[i] = 1
    $('step').textContent = 'Page ' + (i + 1) + ' of ' + pages.length
    $('page').innerHTML = p.quiz ? quizHtml() : '<h1 id="ph" tabindex="-1">' + esc(p.title) + '</h1>' + p.html
    $('back').style.visibility = i ? 'visible' : 'hidden'
    $('next').textContent = p.quiz ? 'Check my answers' : (i === pages.length - 2 ? 'Go to the knowledge check' : 'Next')
    $('bar').style.width = Math.round(Object.keys(visited).length / pages.length * 100) + '%'
    var g = $('page').querySelector('.gsearch')
    if (g) g.oninput = function () {
      var t = g.value.trim().toLowerCase()
      Array.prototype.forEach.call($('page').querySelectorAll('dl.gloss dt'), function (dt) {
        var dd = dt.nextElementSibling, hit = !t || (dt.textContent + ' ' + dd.textContent).toLowerCase().indexOf(t) >= 0
        dt.hidden = dd.hidden = !hit
      })
    }
    toc()
    set('cmi.core.lesson_location', i)
    set('cmi.suspend_data', JSON.stringify({ v: Object.keys(visited).map(Number) }))
    commit()
    if (focus) { var ph = $('ph'); if (ph) ph.focus(); window.scrollTo(0, 0) }
  }

  function go(n) { i = Math.max(0, Math.min(pages.length - 1, n)); show(true) }

  function grade() {
    var qs = C.quiz.questions, right = 0, unanswered = 0
    qs.forEach(function (q, n) {
      var c = document.querySelector('input[name="q' + n + '"]:checked'), fb = $('fb' + n)
      if (!c) { unanswered++; fb.innerHTML = '<span class="bad">Choose an answer.</span>'; return }
      var ok = +c.value === q.answer; if (ok) right++
      fb.innerHTML = (ok ? '<span class="ok">Correct.</span> ' : '<span class="bad">Not quite.</span> ') + esc(q.why)
    })
    if (unanswered) { $('result').innerHTML = '<span class="bad">Answer every question, then check again.</span>'; return }
    var score = Math.round(right / qs.length * 100), pass = score >= C.mastery
    $('result').innerHTML = pass
      ? '<span class="ok">Passed: ' + right + ' of ' + qs.length + ' (' + score + '%). You have completed this course.</span>'
      : '<span class="bad">' + right + ' of ' + qs.length + ' (' + score + '%). You need ' + C.mastery + '% to pass. Review the pages, then try again.</span>'
    set('cmi.core.score.min', 0); set('cmi.core.score.max', 100); set('cmi.core.score.raw', score)
    if (status !== 'passed') { set('cmi.core.lesson_status', pass ? 'passed' : 'failed'); if (pass) status = 'passed' }
    commit()
  }

  function hhmmss(ms) { var s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); s = s % 60; return (h < 10 ? '000' : h < 100 ? '00' : h < 1000 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s }
  function finish() { if (finished || !api) return; finished = true; set('cmi.core.session_time', hhmmss(Date.now() - started)); set('cmi.core.exit', status === 'passed' ? '' : 'suspend'); commit(); try { api.LMSFinish('') } catch (e) {} }

  $('back').onclick = function () { go(i - 1) }
  $('next').onclick = function () { if (pages[i].quiz) grade(); else go(i + 1) }
  window.addEventListener('pagehide', finish)
  window.addEventListener('beforeunload', finish)
  show(false)
})()
