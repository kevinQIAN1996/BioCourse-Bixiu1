'use strict';

(() => {
  const picker = document.querySelector('#choose-courses');
  const summary = picker.querySelector('summary');
  const book = document.querySelector('#courseBook');
  const chapter = document.querySelector('#courseChapter');
  const section = document.querySelector('#courseSection');
  const search = document.querySelector('#search');
  const clear = document.querySelector('#clearFilters');
  const count = document.querySelector('#resultCount');
  const empty = document.querySelector('#empty');
  const path = document.querySelector('#coursePath');
  const status = document.querySelector('#curriculumStatus');
  const results = document.querySelector('#catalogResults');
  const cards = [...results.querySelectorAll('.card')];
  const progressPanel = document.querySelector('#teachingProgress');
  const progressTabs = [...progressPanel.querySelectorAll('[data-teaching-filter]')];
  const notice = document.querySelector('#teachingNotice');
  const progressKey = 'biocourse.teaching-progress.v1';
  const progressControls = new Map();
  const topicIds = new Set(cards.map(card => card.dataset.topic));
  let completed = new Set();
  let progressFilter = 'pending';
  let curriculum;
  let loading;

  function readProgress(value) {
    const ids = JSON.parse(value ?? '[]');
    return new Set(Array.isArray(ids) ? ids.filter(id => topicIds.has(id)) : []);
  }

  function loadProgress() {
    try {
      completed = readProgress(localStorage.getItem(progressKey));
    } catch {
      notice.textContent = '无法读取本机进度。新标记会尝试重新保存。';
    }
  }

  function setComplete(card) {
    try {
      // Read the latest saved value so marking one topic preserves other tabs' changes.
      completed = readProgress(localStorage.getItem(progressKey));
    } catch {
      // Keep this tab usable when browser storage is unavailable.
    }
    const id = card.dataset.topic;
    if (completed.has(id)) completed.delete(id);
    else completed.add(id);
    const isComplete = completed.has(id);
    const title = card.querySelector('h3').textContent.trim();
    try {
      localStorage.setItem(progressKey, JSON.stringify([...completed]));
      notice.textContent = title + (isComplete
        ? '已移到「已上完」。'
        : '已移回「未上完」。');
    } catch {
      notice.textContent = '已更新《' + title + '》的标记，仅在当前页面有效。浏览器暂时无法保存。';
    }
    render();
    if (card.hidden) {
      const next = cards.slice(cards.indexOf(card) + 1).find(item => !item.hidden);
      (progressControls.get(next)?.button ?? progressTabs.find(tab => tab.dataset.teachingFilter === progressFilter)).focus({preventScroll: true});
    } else {
      progressControls.get(card).button.focus({preventScroll: true});
    }
  }

  function updateProgressControls() {
    const totals = {pending: cards.length - completed.size, complete: completed.size, all: cards.length};
    for (const tab of progressTabs) {
      const filter = tab.dataset.teachingFilter;
      tab.setAttribute('aria-pressed', String(filter === progressFilter));
      tab.querySelector('.teaching-count').textContent = totals[filter];
    }
    for (const [card, {badge, button}] of progressControls) {
      const isComplete = completed.has(card.dataset.topic);
      const label = isComplete ? '移回未上完' : '标记已上完';
      card.classList.toggle('teaching-complete', isComplete);
      badge.textContent = isComplete ? '✓ 已上完' : '未上完';
      button.textContent = label;
      button.setAttribute('aria-label', label + '：《' + card.querySelector('h3').textContent.trim() + '》');
    }
    // Keep all completed topics after pending ones in both visual and keyboard order.
    const ordered = [...cards.filter(card => !completed.has(card.dataset.topic)),
      ...cards.filter(card => completed.has(card.dataset.topic))];
    if (ordered.some((card, index) => results.children[index] !== card)) {
      for (const card of ordered) results.insertBefore(card, empty);
    }
  }

  function setOptions(select, placeholder, entries = []) {
    select.replaceChildren(new Option(placeholder, ''), ...entries.map(([id, label]) => new Option(label, id)));
  }

  function updateSections() {
    const sections = curriculum?.sections[book.value]?.[chapter.value] || {};
    setOptions(section, '本章全部小节', Object.entries(sections).map(([n, title]) => [n, '第' + n + '节 · ' + title]));
    section.closest('label').hidden = !chapter.value;
  }

  function updateChapters() {
    const chapters = curriculum?.chapters[book.value] || {};
    setOptions(chapter, '本册全部章节', Object.entries(chapters).map(([n, title]) => [n, '第' + n + '章 · ' + title]));
    chapter.closest('label').hidden = !book.value;
    updateSections();
  }

  function render() {
    updateProgressControls();
    const query = search.value.trim().toLocaleLowerCase();
    const chapterKey = book.value + '-' + chapter.value;
    let visible = 0;

    for (const card of cards) {
      const isComplete = completed.has(card.dataset.topic);
      const progressMatches = progressFilter === 'all' || (progressFilter === 'complete' ? isComplete : !isComplete);
      const matches = (!book.value || card.dataset.category === book.value) &&
        (!chapter.value || card.dataset.chapter === chapterKey) &&
        (!section.value || card.dataset.sections.split(',').includes(section.value)) &&
        (!query || card.dataset.search.toLocaleLowerCase().includes(query)) && progressMatches;
      card.hidden = !matches;
      if (matches) visible++;
    }

    empty.hidden = visible > 0;
    empty.textContent = progressFilter === 'complete' && !completed.size
      ? '还没有已上完的课件。上完一节后，在卡片上点「标记已上完」。'
      : progressFilter === 'pending' && cards.length === completed.size
        ? '所有课件都已标记为上完。可以切换到「已上完」回看。'
        : '当前筛选没有匹配的课件。可以切换教学进度，或清除搜索和章节筛选。';
    clear.hidden = !query && !book.value;
    count.textContent = '显示 ' + visible + ' 个课题';

    const bookLabel = book.value ? book.selectedOptions[0].text.split(' · ')[0] : '';
    path.textContent = [
      bookLabel,
      chapter.value && '第' + chapter.value + '章',
      section.value && '第' + section.value + '节'
    ].filter(Boolean).join(' / ') || '教材 → 章 → 节';
  }

  async function loadCurriculum() {
    if (curriculum || loading) return;
    loading = true;
    book.disabled = true;
    status.hidden = false;
    status.textContent = '正在加载教材目录…';

    try {
      const response = await fetch('curriculum.json', {signal: AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error('教材目录不可用');
      const data = await response.json();
      if (!data.books || !data.chapters || !data.sections) throw new Error('教材目录格式错误');

      const order = ['cell', 'gene', 'physiology', 'eco', 'biotech'];
      const books = Object.entries(data.books).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
      setOptions(book, '全部教材', books);
      curriculum = data;
      book.disabled = false;
      status.hidden = true;
    } catch {
      status.textContent = '暂时无法载入教材目录。可先搜索课题，或收起后重新打开。';
    } finally {
      loading = false;
    }
  }

  picker.addEventListener('toggle', () => { if (picker.open) loadCurriculum(); });
  book.addEventListener('change', () => { updateChapters(); render(); });
  chapter.addEventListener('change', () => { updateSections(); render(); });
  section.addEventListener('change', render);
  search.addEventListener('input', render);
  clear.addEventListener('click', () => {
    const hadSearch = search.value.trim();
    search.value = '';
    book.value = '';
    updateChapters();
    render();
    (hadSearch ? search : summary).focus({preventScroll: true});
  });

  function openFromLink() {
    if (location.hash === '#choose-courses') {
      picker.open = true;
      loadCurriculum();
    }
  }

  for (const card of cards) {
    const row = document.createElement('div');
    row.className = 'teaching-card-progress';
    const badge = document.createElement('span');
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener('click', () => setComplete(card));
    row.append(badge, button);
    card.querySelector('.card-body').append(row);
    progressControls.set(card, {badge, button});
  }
  for (const tab of progressTabs) {
    tab.addEventListener('click', () => {
      progressFilter = tab.dataset.teachingFilter;
      render();
    });
  }
  addEventListener('storage', event => {
    if (event.key === progressKey || event.key === null) {
      loadProgress();
      render();
    }
  });
  addEventListener('hashchange', openFromLink);
  loadProgress();
  progressPanel.hidden = false;
  render();
  openFromLink();
})();
