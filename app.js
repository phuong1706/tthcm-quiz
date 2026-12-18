(function () {
  'use strict';

  const STORAGE_KEY = 'tthcm_quiz_progress_v1';
  const THEME_KEY = 'tthcm_quiz_theme';
  const LETTERS = ['A', 'B', 'C', 'D'];

  const DE1 = window.TTHCM_DE1 || { id: 'de1', title: 'Thi thử số 1 năm 2026', questions: [] };
  const DE2 = window.TTHCM_DE2 || { id: 'de2', title: 'Thi thử số 2 năm 2026', questions: [] };
  const DE3 = window.TTHCM_DE3 || { id: 'de3', title: 'Thi thử số 3 năm 2026', questions: [] };

  const ALL_QUESTIONS = [
    ...DE1.questions.map((q) => ({ ...q, uid: `de1_${q.id}`, sourceLabel: `Đề 1 - Câu ${q.id}` })),
    ...DE2.questions.map((q) => ({ ...q, uid: `de2_${q.id}`, sourceLabel: `Đề 2 - Câu ${q.id}` })),
    ...DE3.questions.map((q) => ({ ...q, uid: `de3_${q.id}`, sourceLabel: `Đề 3 - Câu ${q.id}` }))
  ];

  const QUESTION_MAP = new Map(ALL_QUESTIONS.map((q) => [q.uid, q]));

  // State
  let progress = loadProgress();
  let selectedSource = 'de1';
  let selectedMode = 'practice';
  let currentView = 'home';

  let session = {
    mode: 'practice',
    sourceTitle: '',
    items: [],
    currentIndex: 0,
    answers: {},     // uid -> chosen displayed option index
    flagged: {},     // uid -> boolean
    submitted: false,
    timerId: null,
    secondsLeft: 0,
    totalSeconds: 0,
    elapsedSeconds: 0
  };

  let studyState = {
    items: [],
    hideAnswers: false,
    onlyStarred: false,
    query: ''
  };

  let resultFilter = 'all';

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { correct: {}, wrong: {}, starred: {} };
      const parsed = JSON.parse(raw);
      return {
        correct: parsed.correct || {},
        wrong: parsed.wrong || {},
        starred: parsed.starred || {}
      };
    } catch {
      return { correct: {}, wrong: {}, starred: {} };
    }
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Ignore storage quota errors
    }
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || 'light';
    applyTheme(saved);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    $('theme-icon').textContent = theme === 'dark' ? '☀️' : '🌙';
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
  }

  function removeDiacritics(str) {
    return str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function prepareItem(rawQ, shuffleOptions) {
    const indexed = rawQ.options.map((text, idx) => ({ text, isCorrect: idx === rawQ.answer }));
    const arranged = shuffleOptions ? shuffleArray(indexed) : indexed;
    return {
      uid: rawQ.uid,
      id: rawQ.id,
      sourceLabel: rawQ.sourceLabel,
      q: rawQ.q,
      options: arranged.map((o) => o.text),
      answerIndex: arranged.findIndex((o) => o.isCorrect)
    };
  }

  function getSourceQuestions(source) {
    if (source === 'de1') return ALL_QUESTIONS.filter((q) => q.uid.startsWith('de1_'));
    if (source === 'de2') return ALL_QUESTIONS.filter((q) => q.uid.startsWith('de2_'));
    if (source === 'de3') return ALL_QUESTIONS.filter((q) => q.uid.startsWith('de3_'));
    if (source === 'all') return [...ALL_QUESTIONS];
    if (source === 'wrong') return ALL_QUESTIONS.filter((q) => progress.wrong[q.uid]);
    if (source === 'starred') return ALL_QUESTIONS.filter((q) => progress.starred[q.uid]);
    return [];
  }

  function getSourceTitle(source) {
    switch (source) {
      case 'de1': return 'Đề thi thử số 1 năm 2026';
      case 'de2': return 'Đề thi thử số 2 năm 2026 (Mới update)';
      case 'de3': return 'Đề thi thử số 3 năm 2026 (Mới update)';
      case 'all': return 'Tổng hợp Đề 1, 2 & 3 (240 câu)';
      case 'wrong': return 'Ôn lại câu làm sai';
      case 'starred': return 'Câu hỏi đã đánh dấu ★';
      default: return 'Ngân hàng câu hỏi';
    }
  }

  function showView(name) {
    currentView = name;
    ['home', 'quiz', 'result', 'study'].forEach((v) => {
      $(`view-${v}`).classList.toggle('hidden', v !== name);
    });
    $('btn-back-home').classList.toggle('hidden', name === 'home');
    closePaletteDrawer();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function stopTimer() {
    if (session.timerId) {
      clearInterval(session.timerId);
      session.timerId = null;
    }
  }

  function formatDuration(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  // HOME
  function renderHomeStats() {
    const correctCount = Object.keys(progress.correct).length;
    const wrongCount = Object.keys(progress.wrong).length;
    const starredCount = Object.keys(progress.starred).length;
    const totalAttempted = correctCount + wrongCount;
    const accuracy = totalAttempted > 0 ? Math.round((correctCount / totalAttempted) * 100) : 0;

    $('stat-correct').textContent = correctCount;
    $('stat-wrong').textContent = wrongCount;
    $('stat-starred').textContent = starredCount;
    $('stat-accuracy').textContent = `${accuracy}%`;

    $('badge-wrong-count').textContent = `${wrongCount} câu`;
    $('badge-starred-count').textContent = `${starredCount} câu`;

    $('card-source-wrong').classList.toggle('disabled', wrongCount === 0);
    $('card-source-starred').classList.toggle('disabled', starredCount === 0);
  }

  function setupHomeListeners() {
    document.querySelectorAll('.source-card').forEach((card) => {
      card.addEventListener('click', () => {
        selectedSource = card.dataset.source;
        document.querySelectorAll('.source-card').forEach((c) => {
          c.classList.toggle('active', c === card);
        });
        card.querySelector('input').checked = true;
        $('start-error').classList.add('hidden');
      });
    });

    document.querySelectorAll('.mode-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        selectedMode = tab.dataset.mode;
        document.querySelectorAll('.mode-tab').forEach((t) => {
          t.classList.toggle('active', t === tab);
        });
        $('exam-config-block').style.display = selectedMode === 'exam' ? 'flex' : 'none';
        $('shuffle-options-block').style.display = selectedMode === 'study' ? 'none' : 'flex';
        $('start-error').classList.add('hidden');
      });
    });

    $('btn-reset-progress').addEventListener('click', () => {
      if (!confirm('Bạn có chắc muốn xóa toàn bộ tiến độ, câu sai và câu đánh dấu không?')) return;
      progress = { correct: {}, wrong: {}, starred: {} };
      saveProgress();
      renderHomeStats();
    });

    $('btn-start').addEventListener('click', startSelectedMode);
  }

  function startSelectedMode() {
    const rawList = getSourceQuestions(selectedSource);
    const errEl = $('start-error');

    if (rawList.length === 0) {
      errEl.textContent =
        selectedSource === 'wrong'
          ? 'Bạn chưa có câu nào làm sai. Hãy luyện tập trước nhé!'
          : 'Bạn chưa đánh dấu ★ câu hỏi nào.';
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');

    if (selectedMode === 'study') {
      startStudySheet(rawList, getSourceTitle(selectedSource));
      return;
    }

    const doShuffleQ = $('opt-shuffle-questions').checked;
    const doShuffleOpt = $('opt-shuffle-options').checked;

    let chosen = doShuffleQ ? shuffleArray(rawList) : [...rawList];

    if (selectedMode === 'exam') {
      const countVal = $('exam-count').value;
      if (countVal !== 'all') {
        const limit = parseInt(countVal, 10);
        if (!doShuffleQ && limit < chosen.length) {
          chosen = shuffleArray(chosen);
        }
        chosen = chosen.slice(0, Math.min(limit, chosen.length));
      }
    }

    const items = chosen.map((q) => prepareItem(q, doShuffleOpt));
    startQuizSession({
      mode: selectedMode,
      sourceTitle: getSourceTitle(selectedSource),
      items,
      timeMinutes: selectedMode === 'exam' ? parseInt($('exam-time').value, 10) : 0
    });
  }

  // QUIZ SESSION
  function startQuizSession({ mode, sourceTitle, items, timeMinutes }) {
    stopTimer();
    session = {
      mode,
      sourceTitle,
      items,
      currentIndex: 0,
      answers: {},
      flagged: {},
      submitted: false,
      timerId: null,
      secondsLeft: timeMinutes > 0 ? timeMinutes * 60 : 0,
      totalSeconds: timeMinutes > 0 ? timeMinutes * 60 : 0,
      elapsedSeconds: 0
    };

    $('quiz-mode-tag').textContent = mode === 'exam' ? 'Thi thử' : 'Ôn tập';
    $('quiz-source-title').textContent = sourceTitle;
    $('btn-submit-exam').classList.toggle('hidden', mode !== 'exam');
    $('btn-flag-question').classList.toggle('hidden', mode !== 'exam');

    if (mode === 'exam' && session.totalSeconds > 0) {
      $('quiz-timer').classList.remove('hidden', 'warning');
      $('timer-display').textContent = formatDuration(session.secondsLeft);
      session.timerId = setInterval(() => {
        session.secondsLeft--;
        session.elapsedSeconds++;
        $('timer-display').textContent = formatDuration(Math.max(0, session.secondsLeft));
        if (session.secondsLeft <= 60) {
          $('quiz-timer').classList.add('warning');
        }
        if (session.secondsLeft <= 0) {
          submitExam(true);
        }
      }, 1000);
    } else if (mode === 'exam') {
      $('quiz-timer').classList.remove('hidden', 'warning');
      $('timer-display').textContent = '00:00';
      session.timerId = setInterval(() => {
        session.elapsedSeconds++;
        $('timer-display').textContent = formatDuration(session.elapsedSeconds);
      }, 1000);
    } else {
      $('quiz-timer').classList.add('hidden');
    }

    renderPaletteLegend();
    showView('quiz');
    renderCurrentQuestion();
  }

  function renderPaletteLegend() {
    const legend = $('palette-legend');
    if (session.mode === 'practice') {
      legend.innerHTML = `
        <span class="legend-item"><i class="dot dot-correct"></i> Đúng</span>
        <span class="legend-item"><i class="dot dot-wrong"></i> Sai</span>
        <span class="legend-item"><i class="dot"></i> Chưa làm</span>
      `;
    } else {
      legend.innerHTML = `
        <span class="legend-item"><i class="dot dot-answered"></i> Đã chọn</span>
        <span class="legend-item"><i class="dot dot-flagged"></i> Gắn cờ</span>
        <span class="legend-item"><i class="dot"></i> Chưa làm</span>
      `;
    }
  }

  function renderCurrentQuestion() {
    const item = session.items[session.currentIndex];
    const total = session.items.length;
    const chosenIdx = session.answers[item.uid];
    const isAnswered = chosenIdx !== undefined;

    $('q-number').textContent = `Câu ${session.currentIndex + 1}`;
    $('q-origin').textContent = item.sourceLabel;
    $('question-text').textContent = item.q;
    $('quiz-progress-text').textContent = `Câu ${session.currentIndex + 1} / ${total}`;
    $('quiz-progress-bar').style.width = `${((session.currentIndex + 1) / total) * 100}%`;

    // Star & Flag state
    const isStarred = !!progress.starred[item.uid];
    const starBtn = $('btn-star-question');
    starBtn.textContent = isStarred ? '★ Đã đánh dấu' : '☆ Đánh dấu';
    starBtn.classList.toggle('active-star', isStarred);

    const isFlagged = !!session.flagged[item.uid];
    const flagBtn = $('btn-flag-question');
    flagBtn.textContent = isFlagged ? '⚑ Đã gắn cờ' : '⚑ Gắn cờ';
    flagBtn.classList.toggle('active-flag', isFlagged);

    // Options
    const optionsEl = $('options-list');
    optionsEl.innerHTML = '';

    item.options.forEach((optText, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-btn';

      if (session.mode === 'practice' && isAnswered) {
        btn.disabled = true;
        if (idx === item.answerIndex) {
          btn.classList.add('correct');
        } else if (idx === chosenIdx) {
          btn.classList.add('wrong');
        }
      } else if (session.mode === 'exam' && idx === chosenIdx) {
        btn.classList.add('selected');
      }

      btn.innerHTML = `
        <span class="option-letter">${LETTERS[idx]}</span>
        <span class="option-text"></span>
      `;
      btn.querySelector('.option-text').textContent = optText;
      btn.addEventListener('click', () => handleSelectOption(idx));
      optionsEl.appendChild(btn);
    });

    // Feedback banner in Practice mode
    const feedbackEl = $('feedback-banner');
    if (session.mode === 'practice' && isAnswered) {
      const ok = chosenIdx === item.answerIndex;
      feedbackEl.classList.remove('hidden', 'is-correct', 'is-wrong');
      feedbackEl.classList.add(ok ? 'is-correct' : 'is-wrong');
      feedbackEl.textContent = ok
        ? `Chính xác! Đáp án đúng là ${LETTERS[item.answerIndex]}.`
        : `Chưa chính xác. Đáp án đúng là ${LETTERS[item.answerIndex]}: ${item.options[item.answerIndex]}`;
    } else {
      feedbackEl.classList.add('hidden');
    }

    $('btn-prev').disabled = session.currentIndex === 0;
    $('btn-next').textContent =
      session.currentIndex === total - 1
        ? session.mode === 'exam'
          ? 'Xem lại / Nộp bài'
          : 'Hoàn tất ✓'
        : 'Câu tiếp →';

    renderPalette();
  }

  function handleSelectOption(idx) {
    const item = session.items[session.currentIndex];
    if (session.mode === 'practice' && session.answers[item.uid] !== undefined) {
      return;
    }

    session.answers[item.uid] = idx;

    if (session.mode === 'practice') {
      const isCorrect = idx === item.answerIndex;
      if (isCorrect) {
        progress.correct[item.uid] = true;
        delete progress.wrong[item.uid];
      } else {
        progress.wrong[item.uid] = true;
        delete progress.correct[item.uid];
      }
      saveProgress();
    }

    renderCurrentQuestion();
  }

  function renderPalette() {
    const grid = $('palette-grid');
    grid.innerHTML = '';

    let answeredCount = 0;
    let correctCount = 0;

    session.items.forEach((item, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-item';
      btn.textContent = index + 1;

      if (index === session.currentIndex) btn.classList.add('current');
      if (session.flagged[item.uid]) btn.classList.add('is-flagged');

      const chosen = session.answers[item.uid];
      if (chosen !== undefined) {
        answeredCount++;
        if (session.mode === 'practice') {
          if (chosen === item.answerIndex) {
            btn.classList.add('is-correct');
            correctCount++;
          } else {
            btn.classList.add('is-wrong');
          }
        } else {
          btn.classList.add('is-answered');
        }
      }

      btn.addEventListener('click', () => {
        session.currentIndex = index;
        renderCurrentQuestion();
        closePaletteDrawer();
      });

      grid.appendChild(btn);
    });

    const summary = $('palette-summary');
    if (session.mode === 'practice') {
      summary.innerHTML = `<span>Đã làm: <strong>${answeredCount}/${session.items.length}</strong></span><span>Đúng: <strong>${correctCount}</strong></span>`;
    } else {
      summary.innerHTML = `<span>Đã chọn: <strong>${answeredCount}/${session.items.length}</strong></span><span>Chưa làm: <strong>${session.items.length - answeredCount}</strong></span>`;
    }
  }

  function submitExam(autoTimeout = false) {
    if (session.submitted) return;
    if (!autoTimeout) {
      const answeredCount = Object.keys(session.answers).length;
      const total = session.items.length;
      const msg =
        answeredCount < total
          ? `Bạn mới làm ${answeredCount}/${total} câu. Bạn có chắc chắn muốn nộp bài?`
          : `Bạn đã hoàn thành ${total}/${total} câu. Xác nhận nộp bài?`;
      if (!confirm(msg)) return;
    }

    stopTimer();
    session.submitted = true;

    let correct = 0;
    let wrong = 0;
    let unanswered = 0;

    session.items.forEach((item) => {
      const chosen = session.answers[item.uid];
      if (chosen === undefined) {
        unanswered++;
      } else if (chosen === item.answerIndex) {
        correct++;
        progress.correct[item.uid] = true;
        delete progress.wrong[item.uid];
      } else {
        wrong++;
        progress.wrong[item.uid] = true;
        delete progress.correct[item.uid];
      }
    });
    saveProgress();

    const total = session.items.length;
    const grade = total > 0 ? ((correct / total) * 10).toFixed(2) : '0.00';
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;

    $('result-grade').textContent = grade;
    $('result-badge').textContent = autoTimeout ? 'Hết thời gian làm bài' : 'Đã nộp bài';
    $('result-title').textContent = `Kết quả: ${correct}/${total} câu đúng (${pct}%)`;
    $('result-subtitle').textContent = `Nguồn câu hỏi: ${session.sourceTitle}`;
    $('res-correct').textContent = correct;
    $('res-wrong').textContent = wrong;
    $('res-unanswered').textContent = unanswered;
    $('res-time').textContent = formatDuration(session.elapsedSeconds);

    const wrongUids = session.items.filter((item) => session.answers[item.uid] !== item.answerIndex);
    $('btn-review-wrong-only').classList.toggle('hidden', wrongUids.length === 0);

    resultFilter = 'all';
    document.querySelectorAll('#result-filters .filter-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.filter === 'all');
    });

    renderResultReview();
    showView('result');
  }

  function renderResultReview() {
    const container = $('result-review-list');
    container.innerHTML = '';

    const filtered = session.items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        const chosen = session.answers[item.uid];
        const isCorrect = chosen === item.answerIndex;
        if (resultFilter === 'correct') return isCorrect;
        if (resultFilter === 'wrong') return !isCorrect;
        return true;
      });

    if (filtered.length === 0) {
      container.innerHTML = '<div class="empty-state">Không có câu hỏi nào trong mục lọc này.</div>';
      return;
    }

    filtered.forEach(({ item, idx }) => {
      const chosen = session.answers[item.uid];
      const isCorrect = chosen === item.answerIndex;
      const isSkipped = chosen === undefined;

      const card = document.createElement('div');
      card.className = 'review-item';

      const statusClass = isCorrect ? 'ok' : isSkipped ? 'skip' : 'bad';
      const statusText = isCorrect ? 'Đúng' : isSkipped ? 'Chưa làm' : 'Sai';

      card.innerHTML = `
        <div class="review-item-head">
          <div class="q-badges">
            <span class="q-number">Câu ${idx + 1}</span>
            <span class="q-origin">${item.sourceLabel}</span>
          </div>
          <span class="review-status ${statusClass}">${statusText}</span>
        </div>
        <div class="review-q"></div>
        <div class="review-options"></div>
      `;

      card.querySelector('.review-q').textContent = item.q;
      const optsContainer = card.querySelector('.review-options');

      item.options.forEach((optText, optIdx) => {
        const row = document.createElement('div');
        row.className = 'mini-option';
        if (optIdx === item.answerIndex) row.classList.add('is-answer');
        else if (optIdx === chosen) row.classList.add('is-user-wrong');

        const marker =
          optIdx === item.answerIndex
            ? '✓'
            : optIdx === chosen
              ? '✗'
              : ' ';
        row.innerHTML = `<strong>${LETTERS[optIdx]}.</strong> <span class="opt-body"></span> <span style="margin-left:auto;font-weight:700">${marker}</span>`;
        row.querySelector('.opt-body').textContent = optText;
        optsContainer.appendChild(row);
      });

      container.appendChild(card);
    });
  }

  // STUDY SHEET
  function startStudySheet(rawList, title) {
    studyState = {
      items: rawList.map((q) => prepareItem(q, false)),
      hideAnswers: false,
      onlyStarred: false,
      query: ''
    };
    $('study-title').textContent = `Tài liệu ôn nhanh — ${title}`;
    $('study-search').value = '';
    $('btn-clear-search').classList.add('hidden');
    $('btn-toggle-answers').textContent = 'Ẩn đáp án';
    $('btn-study-star-filter').classList.remove('active-filter');

    renderStudyList();
    showView('study');
  }

  function renderStudyList() {
    const normQuery = removeDiacritics(studyState.query.trim());
    const filtered = studyState.items.filter((item) => {
      if (studyState.onlyStarred && !progress.starred[item.uid]) return false;
      if (!normQuery) return true;
      const haystack = removeDiacritics(`${item.q} ${item.options.join(' ')}`);
      return haystack.includes(normQuery);
    });

    $('study-count').textContent = `Hiển thị ${filtered.length} / ${studyState.items.length} câu hỏi`;

    const listEl = $('study-list');
    listEl.innerHTML = '';

    if (filtered.length === 0) {
      listEl.innerHTML = '<div class="empty-state">Không tìm thấy câu hỏi phù hợp với bộ lọc hiện tại.</div>';
      return;
    }

    filtered.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'study-item';
      const isStarred = !!progress.starred[item.uid];

      card.innerHTML = `
        <div class="study-item-head">
          <div class="q-badges">
            <span class="q-number">${item.sourceLabel}</span>
          </div>
          <button type="button" class="btn-chip ${isStarred ? 'active-star' : ''}">
            ${isStarred ? '★ Đã đánh dấu' : '☆ Đánh dấu'}
          </button>
        </div>
        <div class="study-q"></div>
        <div class="study-options"></div>
      `;

      card.querySelector('.study-q').textContent = item.q;
      const starBtn = card.querySelector('.btn-chip');
      starBtn.addEventListener('click', () => {
        if (progress.starred[item.uid]) delete progress.starred[item.uid];
        else progress.starred[item.uid] = true;
        saveProgress();
        renderStudyList();
      });

      const optsContainer = card.querySelector('.study-options');
      item.options.forEach((optText, idx) => {
        const row = document.createElement('div');
        row.className = 'mini-option';
        if (!studyState.hideAnswers && idx === item.answerIndex) {
          row.classList.add('is-answer');
        }
        row.innerHTML = `<strong>${LETTERS[idx]}.</strong> <span class="opt-body"></span>`;
        row.querySelector('.opt-body').textContent = optText;
        optsContainer.appendChild(row);
      });

      listEl.appendChild(card);
    });
  }

  // DRAWER & GLOBAL EVENTS
  function openPaletteDrawer() {
    $('palette-sidebar').classList.add('open');
    $('palette-backdrop').classList.remove('hidden');
  }

  function closePaletteDrawer() {
    $('palette-sidebar').classList.remove('open');
    $('palette-backdrop').classList.add('hidden');
  }

  function goHome() {
    if (currentView === 'quiz' && session.mode === 'exam' && !session.submitted) {
      if (!confirm('Bài thi chưa nộp. Bạn có muốn thoát về trang chủ không?')) return;
    }
    stopTimer();
    renderHomeStats();
    showView('home');
  }

  function setupGlobalListeners() {
    $('btn-home').addEventListener('click', goHome);
    $('btn-back-home').addEventListener('click', goHome);
    $('btn-result-home').addEventListener('click', goHome);

    $('btn-theme').addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    $('btn-prev').addEventListener('click', () => {
      if (session.currentIndex > 0) {
        session.currentIndex--;
        renderCurrentQuestion();
      }
    });

    $('btn-next').addEventListener('click', () => {
      if (session.currentIndex < session.items.length - 1) {
        session.currentIndex++;
        renderCurrentQuestion();
      } else if (session.mode === 'exam') {
        submitExam(false);
      } else {
        goHome();
      }
    });

    $('btn-star-question').addEventListener('click', () => {
      const item = session.items[session.currentIndex];
      if (!item) return;
      if (progress.starred[item.uid]) delete progress.starred[item.uid];
      else progress.starred[item.uid] = true;
      saveProgress();
      renderCurrentQuestion();
    });

    $('btn-flag-question').addEventListener('click', () => {
      const item = session.items[session.currentIndex];
      if (!item) return;
      session.flagged[item.uid] = !session.flagged[item.uid];
      renderCurrentQuestion();
    });

    $('btn-submit-exam').addEventListener('click', () => submitExam(false));
    $('btn-toggle-palette').addEventListener('click', openPaletteDrawer);
    $('btn-close-palette').addEventListener('click', closePaletteDrawer);
    $('palette-backdrop').addEventListener('click', closePaletteDrawer);

    // Result actions
    document.querySelectorAll('#result-filters .filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        resultFilter = pill.dataset.filter;
        document.querySelectorAll('#result-filters .filter-pill').forEach((p) => {
          p.classList.toggle('active', p === pill);
        });
        renderResultReview();
      });
    });

    $('btn-retry-exam').addEventListener('click', () => {
      startSelectedMode();
    });

    $('btn-review-wrong-only').addEventListener('click', () => {
      const wrongRaw = session.items
        .filter((item) => session.answers[item.uid] !== item.answerIndex)
        .map((item) => QUESTION_MAP.get(item.uid))
        .filter(Boolean);

      if (wrongRaw.length === 0) return;
      const items = wrongRaw.map((q) => prepareItem(q, false));
      startQuizSession({
        mode: 'practice',
        sourceTitle: 'Ôn lại câu sai vừa làm',
        items,
        timeMinutes: 0
      });
    });

    // Study sheet controls
    $('btn-toggle-answers').addEventListener('click', () => {
      studyState.hideAnswers = !studyState.hideAnswers;
      $('btn-toggle-answers').textContent = studyState.hideAnswers ? 'Hiện đáp án' : 'Ẩn đáp án';
      renderStudyList();
    });

    $('btn-study-star-filter').addEventListener('click', () => {
      studyState.onlyStarred = !studyState.onlyStarred;
      $('btn-study-star-filter').classList.toggle('active-filter', studyState.onlyStarred);
      renderStudyList();
    });

    $('study-search').addEventListener('input', (e) => {
      studyState.query = e.target.value;
      $('btn-clear-search').classList.toggle('hidden', !studyState.query);
      renderStudyList();
    });

    $('btn-clear-search').addEventListener('click', () => {
      studyState.query = '';
      $('study-search').value = '';
      $('btn-clear-search').classList.add('hidden');
      renderStudyList();
    });

    // Keyboard shortcuts in quiz view
    document.addEventListener('keydown', (e) => {
      if (currentView !== 'quiz') return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

      const key = e.key.toLowerCase();
      const optionKeys = { a: 0, b: 1, c: 2, d: 3, '1': 0, '2': 1, '3': 2, '4': 3 };
      if (key in optionKeys) {
        e.preventDefault();
        handleSelectOption(optionKeys[key]);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        $('btn-prev').click();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        $('btn-next').click();
      } else if (key === 's') {
        e.preventDefault();
        $('btn-star-question').click();
      }
    });
  }

  // Init
  initTheme();
  setupHomeListeners();
  setupGlobalListeners();
  renderHomeStats();
})();
