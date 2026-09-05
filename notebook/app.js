(function () {
  "use strict";

  const Core = window.DEKIRUCore;
  const APP_VERSION = "0.7.2";
  const PROJECT_FORMAT = "DEKIRU Notebook Project";
  const PROJECT_FORMAT_VERSION = 1;
  const PROJECT_DB_NAME = "dekiru-notebook-projects";
  const PROJECT_DB_VERSION = 1;
  const CURRENT_PROJECT_KEY = "current";
  const defaultCoverColors = ["#e7f4e8", "#fff0d8", "#e3effb", "#f8e3ec", "#ece6f8"];
  const state = {
    items: [],
    nextSelectedIndex: 0,
    busy: false,
    objectUrls: [],
    units: [],
    nextUnitId: 1,
    problemMeta: new Map(),
    notebookImageCache: new Map(),
    problemCsvLoaded: false,
    coverColorDefaults: [...defaultCoverColors],
    coverColorAssignments: {
      none: new Map(),
      grade: new Map(),
      difficulty: new Map(),
      category: new Map(),
      custom: new Map(),
    },
  };

  const elements = {
    siteHeader: document.querySelector(".site-header"),
    autosaveStatus: document.querySelector("#autosave-status"),
    projectSaveButton: document.querySelector("#project-save-button"),
    projectOpenButton: document.querySelector("#project-open-button"),
    projectFileInput: document.querySelector("#project-file-input"),
    resumeDialog: document.querySelector("#resume-dialog"),
    resumeSummary: document.querySelector("#resume-summary"),
    resumeButton: document.querySelector("#resume-button"),
    startNewButton: document.querySelector("#start-new-button"),
    workflowAnnouncement: document.querySelector("#workflow-announcement"),
    workflowLinks: Array.from(document.querySelectorAll("[data-step-link]")),
    workflowPages: Array.from(document.querySelectorAll("[data-workflow-page]")),
    folderInput: document.querySelector("#folder-input"),
    filesInput: document.querySelector("#files-input"),
    dropZone: document.querySelector("#drop-zone"),
    selectionMessage: document.querySelector("#selection-message"),
    startNumber: document.querySelector("#start-number"),
    sortOrder: document.querySelector("#sort-order"),
    numberError: document.querySelector("#number-error"),
    clearButton: document.querySelector("#clear-button"),
    fileSummary: document.querySelector("#file-summary"),
    previewList: document.querySelector("#preview-list"),
    imagePreviewDialog: document.querySelector("#image-preview-dialog"),
    imagePreviewTitle: document.querySelector("#image-preview-title"),
    imagePreviewImage: document.querySelector("#image-preview-image"),
    imagePreviewClose: document.querySelector("#image-preview-close"),
    exportButton: document.querySelector("#export-button"),
    exportDescription: document.querySelector("#export-description"),
    progressWrap: document.querySelector("#progress-wrap"),
    progressBar: document.querySelector("#progress-bar"),
    progressText: document.querySelector("#progress-text"),
    resultMessage: document.querySelector("#result-message"),
    bookName: document.querySelector("#book-name"),
    gradeName: document.querySelector("#grade-name"),
    chapterName: document.querySelector("#chapter-name"),
    addUnitButton: document.querySelector("#add-unit-button"),
    unitList: document.querySelector("#unit-list"),
    unitError: document.querySelector("#unit-error"),
    problemRange: document.querySelector("#problem-range"),
    problemTableBody: document.querySelector("#problem-table-body"),
    csvInput: document.querySelector("#csv-input"),
    csvImportLabel: document.querySelector("#csv-import-label"),
    csvRequirement: document.querySelector("#csv-requirement"),
    csvImportMessage: document.querySelector("#csv-import-message"),
    csvButton: document.querySelector("#csv-button"),
    csvMessage: document.querySelector("#csv-message"),
    csvTemplateDescription: document.querySelector("#csv-template-description"),
    notebookFieldOptions: document.querySelector("#notebook-field-options"),
    notebookFieldInputs: Array.from(document.querySelectorAll("[data-notebook-field]")),
    notebookInfoPreview: document.querySelector("#notebook-info-preview"),
    coverColorMode: document.querySelector("#cover-color-mode"),
    coverColorHelp: document.querySelector("#cover-color-help"),
    coverColorAssignments: document.querySelector("#cover-color-assignments"),
    coverColorPreview: document.querySelector("#cover-color-preview"),
    colorNumberHeading: document.querySelector("#color-number-heading"),
    coverLocked: document.querySelector("#cover-locked"),
    coverContent: document.querySelector("#cover-content"),
    coverTopLine: document.querySelector("#cover-top-line"),
    coverMainTitle: document.querySelector("#cover-main-title"),
    coverName: document.querySelector("#cover-name"),
    coverFooterMode: document.querySelector("#cover-footer-mode"),
    coverRules: document.querySelector("#cover-rules"),
    coverRange: document.querySelector("#cover-range"),
    coverLayoutNote: document.querySelector("#cover-layout-note"),
    coverColorLegend: document.querySelector("#cover-color-legend"),
    coverPreviewButton: document.querySelector("#cover-preview-button"),
    coverDownloadButton: document.querySelector("#cover-download-button"),
    coverMessage: document.querySelector("#cover-message"),
    notebookLocked: document.querySelector("#notebook-locked"),
    notebookContent: document.querySelector("#notebook-content"),
    notebookRange: document.querySelector("#notebook-range"),
    notebookLayoutNote: document.querySelector("#notebook-layout-note"),
    notebookIncludeCover: document.querySelector("#notebook-include-cover"),
    notebookPreviewButton: document.querySelector("#notebook-preview-button"),
    notebookDownloadButton: document.querySelector("#notebook-download-button"),
    notebookProgressWrap: document.querySelector("#notebook-progress-wrap"),
    notebookProgressBar: document.querySelector("#notebook-progress-bar"),
    notebookProgressText: document.querySelector("#notebook-progress-text"),
    notebookMessage: document.querySelector("#notebook-message"),
  };
  let headerResizeObserver = null;
  let projectDatabasePromise = null;
  let persistenceQueue = Promise.resolve();
  let autosaveTimer = null;
  let autosaveSuspended = true;
  let autosaveAvailable = "indexedDB" in window;
  let pendingStoredProject = null;
  let persistentStorageRequested = false;

  function updateStickyLayout() {
    const height = Math.ceil(elements.siteHeader.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--site-header-height", `${height}px`);
  }

  function setAutosaveStatus(message, status = "saved") {
    elements.autosaveStatus.textContent = message;
    elements.autosaveStatus.dataset.state = status;
  }

  function savedAtLabel(value) {
    const date = new Date(value);
    if (Number.isNaN(date.valueOf())) return "保存日時不明";
    return new Intl.DateTimeFormat("ja-JP", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.addEventListener("success", () => resolve(request.result), { once: true });
      request.addEventListener("error", () => reject(request.error || new Error("端末内の保存領域を開けませんでした。")), { once: true });
    });
  }

  function transactionFinished(transaction) {
    return new Promise((resolve, reject) => {
      transaction.addEventListener("complete", resolve, { once: true });
      transaction.addEventListener("abort", () => reject(transaction.error || new Error("端末内へ保存できませんでした。")), { once: true });
      transaction.addEventListener("error", () => reject(transaction.error || new Error("端末内へ保存できませんでした。")), { once: true });
    });
  }

  function openProjectDatabase() {
    if (!autosaveAvailable) return Promise.reject(new Error("このブラウザは自動保存に対応していません。"));
    if (projectDatabasePromise) return projectDatabasePromise;

    projectDatabasePromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(PROJECT_DB_NAME, PROJECT_DB_VERSION);
      request.addEventListener("upgradeneeded", () => {
        const database = request.result;
        if (!database.objectStoreNames.contains("project")) database.createObjectStore("project");
        if (!database.objectStoreNames.contains("images")) database.createObjectStore("images", { keyPath: "selectedIndex" });
      });
      request.addEventListener("success", () => resolve(request.result), { once: true });
      request.addEventListener("error", () => reject(request.error || new Error("端末内の保存領域を開けませんでした。")), { once: true });
      request.addEventListener("blocked", () => reject(new Error("別の画面で保存領域が使用されています。開いているDEKIRUノートを閉じてください。")), { once: true });
    }).catch((error) => {
      projectDatabasePromise = null;
      autosaveAvailable = false;
      throw error;
    });
    return projectDatabasePromise;
  }

  function projectSnapshot() {
    const coverAssignments = Object.fromEntries(
      Object.entries(state.coverColorAssignments).map(([mode, assignments]) => [mode, [...assignments.entries()]]),
    );
    return {
      format: PROJECT_FORMAT,
      formatVersion: PROJECT_FORMAT_VERSION,
      appVersion: APP_VERSION,
      savedAt: new Date().toISOString(),
      currentStep: workflowStepFromHash(),
      nextSelectedIndex: state.nextSelectedIndex,
      nextUnitId: state.nextUnitId,
      items: state.items.map((item) => ({
        selectedIndex: item.selectedIndex,
        name: item.file.name,
        type: item.file.type,
        size: item.file.size,
        lastModified: item.file.lastModified,
      })),
      units: state.units.map((unit) => ({ ...unit })),
      problemMeta: [...state.problemMeta.entries()].map(([selectedIndex, meta]) => [selectedIndex, { ...meta }]),
      settings: {
        startNumber: elements.startNumber.value,
        sortOrder: elements.sortOrder.value,
        bookName: elements.bookName.value,
        gradeName: elements.gradeName.value,
        chapterName: elements.chapterName.value,
        notebookFields: [...selectedNotebookFields()],
        problemCsvLoaded: state.problemCsvLoaded,
        coverColorMode: elements.coverColorMode.value,
        coverColorDefaults: [...state.coverColorDefaults],
        coverColorAssignments: coverAssignments,
        coverTopLine: elements.coverTopLine.value,
        coverMainTitle: elements.coverMainTitle.value,
        coverName: elements.coverName.value,
        coverFooterMode: elements.coverFooterMode.value,
        coverRules: elements.coverRules.value,
        notebookIncludeCover: elements.notebookIncludeCover.checked,
      },
    };
  }

  function validateProject(project) {
    if (!project || project.format !== PROJECT_FORMAT || !Number.isInteger(project.formatVersion)) {
      throw new Error("DEKIRUノートの作業データではありません。");
    }
    if (project.formatVersion > PROJECT_FORMAT_VERSION) {
      throw new Error("この作業データは新しいバージョンで作られています。DEKIRUノートを更新してください。");
    }
    if (!Array.isArray(project.items) || project.items.length === 0 || project.items.length > 5000) {
      throw new Error("作業データ内の画像情報を確認してください。");
    }
    const ids = new Set();
    for (const item of project.items) {
      if (!Number.isInteger(item.selectedIndex) || item.selectedIndex < 0 || ids.has(item.selectedIndex) || !item.name) {
        throw new Error("作業データ内の画像情報を確認してください。");
      }
      ids.add(item.selectedIndex);
    }
    return project;
  }

  function enqueuePersistence(task) {
    const pending = persistenceQueue.then(task, task);
    persistenceQueue = pending.catch((error) => {
      console.error(error);
      setAutosaveStatus("自動保存できません。作業データを保存してください", "error");
    });
    return pending;
  }

  async function loadStoredProject() {
    const database = await openProjectDatabase();
    const transaction = database.transaction(["project", "images"], "readonly");
    const projectRequest = transaction.objectStore("project").get(CURRENT_PROJECT_KEY);
    const imagesRequest = transaction.objectStore("images").getAll();
    const [project, images] = await Promise.all([requestResult(projectRequest), requestResult(imagesRequest)]);
    await transactionFinished(transaction);
    return project ? { project: validateProject(project), images } : null;
  }

  async function saveCurrentProjectMetadata() {
    if (autosaveSuspended || !autosaveAvailable || state.items.length === 0) return;
    setAutosaveStatus("自動保存中…", "saving");
    const snapshot = projectSnapshot();
    const database = await openProjectDatabase();
    const transaction = database.transaction("project", "readwrite");
    transaction.objectStore("project").put(snapshot, CURRENT_PROJECT_KEY);
    await transactionFinished(transaction);
    setAutosaveStatus(`自動保存済み ${savedAtLabel(snapshot.savedAt)}`);
  }

  function scheduleAutosave(delay = 700) {
    if (autosaveSuspended || !autosaveAvailable || state.items.length === 0) return;
    window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => {
      enqueuePersistence(saveCurrentProjectMetadata).catch(() => {});
    }, delay);
  }

  function persistAddedItems(items) {
    if (!autosaveAvailable || items.length === 0) return;
    setAutosaveStatus("画像を端末内へ保存中…", "saving");
    enqueuePersistence(async () => {
      const snapshot = projectSnapshot();
      const database = await openProjectDatabase();
      const transaction = database.transaction(["project", "images"], "readwrite");
      transaction.objectStore("project").put(snapshot, CURRENT_PROJECT_KEY);
      const imageStore = transaction.objectStore("images");
      for (const item of items) imageStore.put({ selectedIndex: item.selectedIndex, file: item.file });
      await transactionFinished(transaction);
      setAutosaveStatus(`自動保存済み ${savedAtLabel(snapshot.savedAt)}`);
    }).catch(() => {});
  }

  async function replaceStoredProject() {
    if (!autosaveAvailable) return;
    const snapshot = projectSnapshot();
    const database = await openProjectDatabase();
    const transaction = database.transaction(["project", "images"], "readwrite");
    const projectStore = transaction.objectStore("project");
    const imageStore = transaction.objectStore("images");
    projectStore.put(snapshot, CURRENT_PROJECT_KEY);
    imageStore.clear();
    for (const item of state.items) imageStore.put({ selectedIndex: item.selectedIndex, file: item.file });
    await transactionFinished(transaction);
    setAutosaveStatus(`自動保存済み ${savedAtLabel(snapshot.savedAt)}`);
  }

  async function clearStoredProject() {
    window.clearTimeout(autosaveTimer);
    pendingStoredProject = null;
    if (!autosaveAvailable) {
      setAutosaveStatus("自動保存：作業なし");
      return;
    }
    await enqueuePersistence(async () => {
      const database = await openProjectDatabase();
      const transaction = database.transaction(["project", "images"], "readwrite");
      transaction.objectStore("project").clear();
      transaction.objectStore("images").clear();
      await transactionFinished(transaction);
      setAutosaveStatus("自動保存：作業なし");
    });
  }

  function requestPersistentStorage() {
    if (persistentStorageRequested || !navigator.storage || typeof navigator.storage.persist !== "function") return;
    persistentStorageRequested = true;
    navigator.storage.persist().catch(() => {});
  }

  function fileFromStoredImage(item, storedValue) {
    const blob = storedValue && (storedValue.file || storedValue);
    if (!(blob instanceof Blob)) throw new Error(`「${item.name}」の画像データが見つかりません。`);
    return new File([blob], item.name, {
      type: item.type || blob.type || "application/octet-stream",
      lastModified: Number(item.lastModified) || Date.now(),
    });
  }

  function applyProjectSnapshot(project, storedImages) {
    validateProject(project);
    const imageLookup = storedImages instanceof Map
      ? storedImages
      : new Map(storedImages.map((record) => [record.selectedIndex, record]));
    const restoredItems = project.items.map((item) => ({
      selectedIndex: item.selectedIndex,
      file: fileFromStoredImage(item, imageLookup.get(item.selectedIndex)),
    }));
    const settings = project.settings || {};

    cleanObjectUrls();
    state.items = restoredItems;
    state.nextSelectedIndex = Math.max(
      Number(project.nextSelectedIndex) || 0,
      ...restoredItems.map((item) => item.selectedIndex + 1),
    );
    state.units = Array.isArray(project.units) ? project.units.map((unit) => ({ ...unit })) : [];
    state.nextUnitId = Math.max(Number(project.nextUnitId) || 1, ...state.units.map((unit) => Number(unit.id) + 1 || 1));
    state.problemMeta = new Map(Array.isArray(project.problemMeta) ? project.problemMeta : []);
    state.notebookImageCache.clear();
    state.problemCsvLoaded = Boolean(settings.problemCsvLoaded);
    state.coverColorDefaults = Array.isArray(settings.coverColorDefaults) && settings.coverColorDefaults.length
      ? settings.coverColorDefaults.map((color, index) => normalizeHex(color, defaultCoverColors[index % defaultCoverColors.length]))
      : [...defaultCoverColors];
    for (const mode of Object.keys(state.coverColorAssignments)) {
      state.coverColorAssignments[mode].clear();
      const entries = settings.coverColorAssignments && settings.coverColorAssignments[mode];
      if (Array.isArray(entries)) {
        for (const [key, color] of entries) state.coverColorAssignments[mode].set(String(key), normalizeHex(color));
      }
    }

    elements.startNumber.value = String(settings.startNumber || "001");
    if ([...elements.sortOrder.options].some((option) => option.value === settings.sortOrder)) {
      elements.sortOrder.value = settings.sortOrder;
    }
    elements.bookName.value = String(settings.bookName || "");
    elements.gradeName.value = String(settings.gradeName || "");
    elements.chapterName.value = String(settings.chapterName || "");
    const notebookFields = new Set(Array.isArray(settings.notebookFields) ? settings.notebookFields : []);
    for (const input of elements.notebookFieldInputs) input.checked = notebookFields.has(input.dataset.notebookField);
    if ([...elements.coverColorMode.options].some((option) => option.value === settings.coverColorMode)) {
      elements.coverColorMode.value = settings.coverColorMode;
    }
    if (!state.problemCsvLoaded && notebookFields.size === 0) elements.coverColorMode.value = "none";
    elements.coverTopLine.value = String(settings.coverTopLine || "");
    elements.coverMainTitle.value = String(settings.coverMainTitle || "");
    elements.coverName.value = String(settings.coverName || "");
    if ([...elements.coverFooterMode.options].some((option) => option.value === settings.coverFooterMode)) {
      elements.coverFooterMode.value = settings.coverFooterMode;
    }
    elements.coverRules.value = String(settings.coverRules || "");
    elements.notebookIncludeCover.checked = settings.notebookIncludeCover !== false;
    elements.selectionMessage.textContent = `${restoredItems.length}枚の画像と作業内容を復元しました。`;
    elements.resultMessage.textContent = "";
    elements.csvImportMessage.classList.remove("error");
    elements.csvImportMessage.textContent = state.problemCsvLoaded ? "記入済みCSVの内容も復元しました。" : "";
    elements.notebookProgressWrap.hidden = true;
    elements.progressWrap.hidden = true;

    const step = Number(project.currentStep);
    window.history.replaceState(null, "", `#step-${step >= 1 && step <= 6 ? step : 1}`);
    renderNotebookInfoPreview();
    showWorkflowStep();
    render();
  }

  function closeResumeDialog() {
    if (typeof elements.resumeDialog.close === "function" && elements.resumeDialog.open) {
      elements.resumeDialog.close();
    } else {
      elements.resumeDialog.removeAttribute("open");
    }
  }

  function showResumeDialog(stored) {
    pendingStoredProject = stored;
    const project = stored.project;
    const bookName = String(project.settings && project.settings.bookName || "").trim() || "教材名未入力";
    const step = Number(project.currentStep);
    elements.resumeSummary.textContent = `${bookName}・画像${project.items.length}枚・工程${step >= 1 && step <= 6 ? step : 1}まで　最終保存：${savedAtLabel(project.savedAt)}`;
    if (typeof elements.resumeDialog.showModal === "function") {
      elements.resumeDialog.showModal();
    } else {
      elements.resumeDialog.setAttribute("open", "");
    }
  }

  async function initializePersistence() {
    if (!autosaveAvailable) {
      autosaveSuspended = true;
      setAutosaveStatus("自動保存非対応・作業データで保存", "error");
      return;
    }
    try {
      const stored = await loadStoredProject();
      if (stored) {
        setAutosaveStatus(`前回の保存あり ${savedAtLabel(stored.project.savedAt)}`);
        showResumeDialog(stored);
      } else {
        autosaveSuspended = false;
        setAutosaveStatus("自動保存：作業なし");
      }
    } catch (error) {
      console.error(error);
      autosaveSuspended = !autosaveAvailable;
      setAutosaveStatus("自動保存できません。作業データをご利用ください", "error");
    }
  }

  function workflowStepFromHash() {
    const match = window.location.hash.match(/^#step-([1-6])$/);
    return match ? Number(match[1]) : 1;
  }

  function showWorkflowStep({ announce = false } = {}) {
    const step = workflowStepFromHash();
    const currentPage = elements.workflowPages.find((page) => Number(page.dataset.workflowPage) === step);
    if (!currentPage) return;

    for (const page of elements.workflowPages) {
      const isCurrent = page === currentPage;
      page.hidden = !isCurrent;
      page.classList.toggle("is-active", isCurrent);
    }

    for (const link of elements.workflowLinks) {
      if (Number(link.dataset.stepLink) === step) {
        link.setAttribute("aria-current", "step");
      } else {
        link.removeAttribute("aria-current");
      }
    }

    const label = currentPage.dataset.pageLabel || `工程${step}`;
    document.title = `${label}｜DEKIRUノート v${APP_VERSION}`;

    if (announce) {
      elements.workflowAnnouncement.textContent = `工程${step}「${label}」を開きました。`;
      const heading = currentPage.querySelector("h1, h2");
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        window.requestAnimationFrame(() => {
          heading.focus({ preventScroll: true });
          const headerHeight = elements.siteHeader.getBoundingClientRect().height;
          const top = Math.max(0, document.querySelector(".app-shell").offsetTop - headerHeight - 12);
          window.scrollTo({ top, behavior: "smooth" });
        });
      }
    }
  }

  function cleanObjectUrls() {
    closeImagePreview();
    for (const url of state.objectUrls) URL.revokeObjectURL(url);
    state.objectUrls = [];
  }

  function openImagePreview(button) {
    const source = button.dataset.previewSrc;
    if (!source) return;

    const name = button.dataset.previewName || "画像プレビュー";
    elements.imagePreviewTitle.textContent = name;
    elements.imagePreviewImage.src = source;
    elements.imagePreviewImage.alt = `${name}の拡大表示`;

    if (typeof elements.imagePreviewDialog.showModal === "function") {
      if (!elements.imagePreviewDialog.open) elements.imagePreviewDialog.showModal();
    } else {
      elements.imagePreviewDialog.setAttribute("open", "");
    }
  }

  function closeImagePreview() {
    if (elements.imagePreviewDialog.open) {
      if (typeof elements.imagePreviewDialog.close === "function") {
        elements.imagePreviewDialog.close();
      } else {
        elements.imagePreviewDialog.removeAttribute("open");
      }
    }
    elements.imagePreviewImage.removeAttribute("src");
    elements.imagePreviewImage.alt = "";
  }

  function startNumberInfo() {
    const raw = elements.startNumber.value.trim();
    try {
      Core.outputName(raw, 0);
      elements.numberError.textContent = "";
      return { raw, valid: true };
    } catch (error) {
      elements.numberError.textContent = error.message;
      return { raw, valid: false };
    }
  }

  function sortedItems() {
    return Core.sortItems(state.items, elements.sortOrder.value);
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  }

  function formatDate(timestamp) {
    if (!timestamp) return "日時情報なし";
    return new Intl.DateTimeFormat("ja-JP", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(timestamp));
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function createUnit(start, title = "", auto = false) {
    return {
      id: state.nextUnitId++,
      start: String(start),
      title,
      auto,
    };
  }

  function ensureInitialUnit(number, hasFiles) {
    if (!number.valid || !hasFiles) return;
    if (state.units.length === 0) {
      state.units.push(createUnit(number.raw, "", true));
      return;
    }
    if (state.units.length === 1 && state.units[0].auto) {
      state.units[0].start = number.raw;
    }
  }

  function unitRanges(number, itemCount) {
    if (!number.valid) return { valid: false, ranges: [], error: "開始番号を確認してください。" };
    return Core.buildUnitRanges(number.raw, itemCount, state.units);
  }

  function unitForNumber(problemNumber, ranges) {
    const match = ranges.find((range) => problemNumber >= range.numericStart && problemNumber <= range.end);
    return match ? match.title.trim() : "";
  }

  function metaFor(item) {
    if (!state.problemMeta.has(item.selectedIndex)) {
      state.problemMeta.set(item.selectedIndex, {
        category: "",
        grade: "",
        title: "",
        target: "",
        allowed: "",
        difficulty: "",
        colorNumber: "",
        hint: "",
        sourceName: "",
      });
    }
    return state.problemMeta.get(item.selectedIndex);
  }

  const categoryChoices = [
    "標準問題", "最高水準問題", "類題", "例題", "トレーニング",
    "基本問題", "反復基本", "練習問題", "反復練習", "応用問題",
  ];

  function categoryOptions(selected) {
    const choices = ["", ...categoryChoices];
    if (selected && !choices.includes(selected)) choices.push(selected);
    return choices.map((choice) => {
      const label = choice || "未設定";
      return `<option value="${escapeHtml(choice)}" ${choice === selected ? "selected" : ""}>${escapeHtml(label)}</option>`;
    }).join("");
  }

  function gradeOptions(selected) {
    const choices = ["", "１年生", "２年生", "３年生"];
    if (selected && !choices.includes(selected)) choices.push(selected);
    return choices.map((choice) => {
      const label = choice || "未設定";
      return `<option value="${escapeHtml(choice)}" ${choice === selected ? "selected" : ""}>${escapeHtml(label)}</option>`;
    }).join("");
  }

  function gradeSummary(grades) {
    const unique = [...new Set(grades.map((grade) => String(grade || "").trim()).filter(Boolean))];
    if (unique.length === 0) return "";
    if (unique.length === 1) return unique[0];
    const numbers = unique
      .map((grade) => ({ "１年生": 1, "1年生": 1, "２年生": 2, "2年生": 2, "３年生": 3, "3年生": 3 }[grade]))
      .filter(Boolean)
      .sort((a, b) => a - b);
    if (numbers.length === unique.length) {
      const full = ["", "１", "２", "３"];
      return `${full[numbers[0]]}～${full[numbers[numbers.length - 1]]}年生（問題ごと）`;
    }
    return "複数学年（問題ごと）";
  }

  const notebookFieldDefinitions = [
    { id: "title", label: "タイトル", header: "タイトル" },
    { id: "unit", label: "単元", header: "単元" },
    { id: "grade", label: "学年", header: "学年" },
    { id: "category", label: "分類", header: "分類" },
    { id: "target", label: "目標時間", header: "目標時間" },
    { id: "allowed", label: "許容時間", header: "許容時間" },
    { id: "difficulty", label: "難易度", header: "難易度" },
    { id: "hint", label: "ヒント", header: "ヒント" },
  ];

  function selectedNotebookFields() {
    return new Set(
      elements.notebookFieldInputs
        .filter((input) => input.checked)
        .map((input) => input.dataset.notebookField),
    );
  }

  function renderNotebookInfoPreview() {
    const selected = selectedNotebookFields();
    const detailParts = [
      selected.has("unit") ? "第1章 方程式" : "",
      selected.has("grade") ? "2年生" : "",
      selected.has("category") ? "標準問題" : "",
    ].filter(Boolean);
    const chips = [
      selected.has("target") ? "<span>目標 3:00</span>" : "",
      selected.has("allowed") ? "<span>許容 5:00</span>" : "",
      selected.has("difficulty") ? '<span class="difficulty">★★★</span>' : "",
    ].filter(Boolean).join("");
    const title = selected.has("title") ? "方程式を解こう" : "";
    const titleBlock = title || detailParts.length
      ? `<div class="info-preview-title">
          ${title ? `<strong>${title}</strong>` : ""}
          ${detailParts.length ? `<small>${detailParts.join("・")}</small>` : ""}
        </div>`
      : "";
    const hint = selected.has("hint")
      ? '<div class="info-preview-hint"><strong>ヒント</strong><span>移項した項の符号に注意</span></div>'
      : "";
    const recordCells = (className, content = "") => Array.from(
      { length: 8 },
      () => `<span class="info-preview-record-cell ${className}">${content}</span>`,
    ).join("");

    elements.notebookInfoPreview.innerHTML = `
      <div class="info-preview-header">
        <span class="info-preview-number">001</span>
        ${titleBlock}
        ${chips ? `<div class="info-preview-chips">${chips}</div>` : ""}
      </div>
      <div class="info-preview-record-grid" aria-label="8回分の解き直し記録欄">
        <strong class="info-preview-record-label">日付</strong>
        ${recordCells("is-date", "／")}
        <strong class="info-preview-record-label is-result">出来</strong>
        ${recordCells("is-result")}
        <strong class="info-preview-record-label">時間</strong>
        ${recordCells("is-time", "：")}
      </div>
      <div class="info-preview-image">問題画像</div>
      ${hint}
      <div class="info-preview-footer"><span>DEKIRUノート</span><span>001・記録</span></div>
    `;

    const labels = notebookFieldDefinitions
      .filter((field) => selected.has(field.id))
      .map((field) => field.label);
    elements.csvTemplateDescription.textContent = labels.length
      ? `${labels.join("・")}を入力できる表を作ります。表紙の色分けに使える項目も含み、Excel・Googleスプレッドシートで開けます。`
      : "問題番号だけで作る場合、CSVのダウンロードと読み込みは不要です。必要なときだけ使えます。";
  }

  function normalizeHex(value, fallback = "#f7f8f8") {
    const text = String(value || "").trim();
    return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : fallback;
  }

  function mixHex(source, target, targetWeight) {
    const from = normalizeHex(source);
    const to = normalizeHex(target);
    const weight = Math.max(0, Math.min(1, targetWeight));
    const channels = [1, 3, 5].map((offset) => {
      const start = Number.parseInt(from.slice(offset, offset + 2), 16);
      const end = Number.parseInt(to.slice(offset, offset + 2), 16);
      return Math.round(start + ((end - start) * weight)).toString(16).padStart(2, "0");
    });
    return `#${channels.join("")}`;
  }

  function colorLuminance(hex) {
    const color = normalizeHex(hex);
    const channels = [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16) / 255);
    const linear = channels.map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return (0.2126 * linear[0]) + (0.7152 * linear[1]) + (0.0722 * linear[2]);
  }

  function toneForColor(color) {
    const background = normalizeHex(color);
    const isDark = colorLuminance(background) < 0.34;
    return {
      background,
      border: mixHex(background, isDark ? "#ffffff" : "#315f54", 0.42),
      ink: isDark ? "#ffffff" : mixHex(background, "#193d35", 0.72),
    };
  }

  function coverValueForProblem(problem, mode = elements.coverColorMode.value) {
    if (mode === "none") return "色分けなし";
    const values = {
      grade: problem.grade,
      difficulty: problem.difficulty,
      category: problem.category,
      custom: problem.colorNumber,
    };
    return String(values[mode] || "").trim() || "未設定";
  }

  function coverValueFromRecord(record, mode = elements.coverColorMode.value) {
    if (mode === "none") return "色分けなし";
    const headers = {
      grade: "学年",
      difficulty: "難易度",
      category: "分類",
      custom: "色番号",
    };
    return String(record[headers[mode]] || "").trim() || "未設定";
  }

  function actualCoverValues(mode = elements.coverColorMode.value) {
    if (mode === "none") return [];
    const values = [];
    for (const item of sortedItems()) {
      const meta = metaFor(item);
      const value = coverValueForProblem({
        grade: meta.grade || elements.gradeName.value.trim(),
        difficulty: meta.difficulty,
        category: meta.category,
        colorNumber: meta.colorNumber,
      }, mode);
      if (!values.includes(value)) values.push(value);
    }
    return values;
  }

  function coverAssignmentMap(mode = elements.coverColorMode.value) {
    return state.coverColorAssignments[mode];
  }

  function ensureCoverColorAssignments(mode = elements.coverColorMode.value) {
    if (mode === "none") return;
    const assignments = coverAssignmentMap(mode);
    actualCoverValues(mode).forEach((value, index) => {
      if (!assignments.has(value)) {
        assignments.set(value, state.coverColorDefaults[index % state.coverColorDefaults.length]);
      }
    });
  }

  function coverLabelForValue(value, mode = elements.coverColorMode.value) {
    if (value === "未設定") return value;
    if (mode === "difficulty") return `難易度 ${value}`;
    if (mode === "custom") return `色番号 ${value}`;
    return value;
  }

  function activeColorDefinitions(mode = elements.coverColorMode.value) {
    if (mode === "none") return [];
    ensureCoverColorAssignments(mode);
    const assignments = coverAssignmentMap(mode);
    return actualCoverValues(mode).map((value) => ({
      key: value,
      label: coverLabelForValue(value, mode),
      color: assignments.get(value),
    }));
  }

  function colorLegendMarkup() {
    return activeColorDefinitions().map(({ label, color }) => {
      const tone = toneForColor(color);
      return `<span class="color-key-chip" style="background:${tone.background};border-color:${tone.border};color:${tone.ink}">${escapeHtml(label)}</span>`;
    }).join("");
  }

  function coverColorForProblem(problem, mode = elements.coverColorMode.value) {
    if (mode === "none") return "#ffffff";
    ensureCoverColorAssignments(mode);
    return coverAssignmentMap(mode).get(coverValueForProblem(problem, mode)) || "#f7f8f8";
  }

  function coverToneStyle(problem) {
    const tone = toneForColor(coverColorForProblem(problem));
    return `--cell-bg:${tone.background};--cell-border:${tone.border};--cell-ink:${tone.ink}`;
  }

  function updateCoverColorViews() {
    if (elements.coverColorMode.value === "none") {
      elements.coverColorPreview.innerHTML = '<span class="color-empty">すべてのマスを同じ色で表示します。</span>';
      elements.coverColorLegend.innerHTML = "";
      return;
    }
    const legend = colorLegendMarkup();
    const fallback = '<span class="color-empty">対象になる項目がありません。</span>';
    elements.coverColorPreview.innerHTML = legend || fallback;
    elements.coverColorLegend.innerHTML = legend;
  }

  function renderCoverColorControls() {
    const mode = elements.coverColorMode.value;
    elements.colorNumberHeading.hidden = mode !== "custom";
    if (mode === "none") {
      elements.coverColorHelp.textContent = "色分けを使わない場合、記入済みCSVの読み込みは必要ありません。";
      elements.coverColorAssignments.innerHTML = "";
      updateCoverColorViews();
      return;
    }
    const source = state.problemCsvLoaded ? "CSVに記載された" : "④で入力されている";
    elements.coverColorHelp.textContent = mode === "grade"
      ? `${source}学年ごとに、表紙で使う色を選んでください。`
      : mode === "difficulty"
        ? `${source}難易度ごとに、表紙で使う色を選んでください。`
        : mode === "category"
          ? `${source}分類ごとに、表紙で使う色を選んでください。同じ色を複数の分類へ設定できます。`
          : `${source}色番号ごとに、表紙で使う色を選んでください。`;

    const definitions = activeColorDefinitions(mode);
    elements.coverColorAssignments.innerHTML = definitions.length
      ? definitions.map(({ key, label, color }) => `
          <label class="cover-color-assignment">
            <strong>${escapeHtml(label)}</strong>
            <span class="color-picker-wrap">
              <input type="color" value="${normalizeHex(color)}" data-cover-assignment="${escapeHtml(key)}" aria-label="${escapeHtml(label)}の色" />
              <output>${normalizeHex(color)}</output>
            </span>
          </label>
        `).join("")
      : '<p class="color-empty">この項目はCSVに入力されていません。別の色分け方法を選んでください。</p>';
    updateCoverColorViews();
  }

  function chooseCoverColumns(problemCount) {
    if (problemCount <= 60) return 10;
    if (problemCount <= 90) return 12;
    if (problemCount <= 120) return 14;
    return 16;
  }

  function coverData() {
    const number = startNumberInfo();
    const items = sortedItems();
    const ranges = unitRanges(number, items.length);
    if (!number.valid || items.length === 0 || !ranges.valid) {
      return { valid: false, groups: [], problems: [], columns: 10, totalRows: 0 };
    }

    const problems = items.map((item, index) => {
      const numericNumber = Number(number.raw) + index;
      const label = Core.outputName(number.raw, index).replace(".png", "");
      const meta = metaFor(item);
      return {
        number: numericNumber,
        label,
        unit: unitForNumber(numericNumber, ranges.ranges) || "問題一覧",
        grade: meta.grade || elements.gradeName.value.trim() || "学年未設定",
        category: meta.category || "",
        difficulty: meta.difficulty || "",
        colorNumber: meta.colorNumber || "",
      };
    });

    const groups = [];
    for (const problem of problems) {
      const previous = groups[groups.length - 1];
      if (!previous || previous.unit !== problem.unit) {
        groups.push({ unit: problem.unit, problems: [problem] });
      } else {
        previous.problems.push(problem);
      }
    }

    const columns = chooseCoverColumns(problems.length);
    for (const group of groups) group.rows = Math.ceil(group.problems.length / columns);
    return {
      valid: true,
      groups,
      problems,
      columns,
      totalRows: groups.reduce((sum, group) => sum + group.rows, 0),
    };
  }

  function showCoverFooter(data) {
    const mode = elements.coverFooterMode.value;
    if (mode === "show") return true;
    if (mode === "hide") return false;
    return data.totalRows <= 5;
  }

  function renderCoverBuilder() {
    const data = coverData();
    const ready = data.valid;
    elements.coverLocked.hidden = ready;
    elements.coverContent.hidden = !ready;
    elements.coverPreviewButton.disabled = !ready;
    elements.coverDownloadButton.disabled = !ready;
    if (!ready) {
      elements.coverRange.textContent = "—";
      elements.coverLayoutNote.textContent = "①の画像、②の開始番号、④の単元区切りを確認してください。CSVの読み込みは必須ではありません。";
      return;
    }

    if (!elements.coverTopLine.value.trim()) elements.coverTopLine.value = elements.bookName.value.trim();
    if (!elements.coverMainTitle.value.trim()) {
      const chapter = elements.chapterName.value.trim();
      elements.coverMainTitle.value = `${chapter ? `${chapter}　` : ""}解き直しノート`;
    }
    const first = data.problems[0].label;
    const last = data.problems[data.problems.length - 1].label;
    elements.coverRange.textContent = `${first}～${last}・${data.problems.length}問・${data.groups.length}単元`;
    const footerNote = showCoverFooter(data)
      ? "下部欄を表示します。"
      : "マスを広げるため、下部欄は表示しません。";
    elements.coverLayoutNote.textContent = `${data.columns}列・${data.totalRows}段で、A4縦1ページに収めます。${footerNote}`;
  }

  function coverRulesMarkup() {
    const lines = elements.coverRules.value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length > 0) {
      return lines.map((line) => `<div class="rule-text">${escapeHtml(line)}</div>`).join("");
    }
    return '<div class="write-line"></div><div class="write-line"></div><div class="write-line"></div>';
  }

  function buildCoverHtml() {
    const data = coverData();
    if (!data.valid) throw new Error("問題情報と単元区切りを確認してください。");

    const coverLegend = activeColorDefinitions().map(({ label, color }) => {
      const tone = toneForColor(color);
      return `<span style="background:${tone.background};border-color:${tone.border};color:${tone.ink}">${escapeHtml(label)}</span>`;
    }).join("");
    const coverLegendMarkup = coverLegend ? `<div class="color-legend">${coverLegend}</div>` : "";
    const colorModeLabel = { grade: "学年別", difficulty: "難易度別", category: "分類別", custom: "指定色" }[elements.coverColorMode.value] || "";

    const unitMarkup = data.groups.map((group) => {
      const cells = group.problems.map((problem) => `
        <div class="progress-cell" style="${coverToneStyle(problem)}">
          <div class="cell-top"><div class="cell-label"><span class="problem-no">${escapeHtml(problem.label)}</span><span class="date-mark">／</span></div></div>
          <div class="cell-bottom"></div>
        </div>
      `).join("");
      return `
        <section class="unit" style="--unit-rows:${group.rows}; flex:${group.rows} 1 0">
          <div class="unit-heading">
            <strong>${escapeHtml(group.unit)}</strong>
            ${colorModeLabel ? `<span class="unit-color-mode">${colorModeLabel}</span>` : ""}
          </div>
          <div class="progress-grid" style="grid-template-columns:repeat(${data.columns}, minmax(0, 1fr)); grid-template-rows:repeat(${group.rows}, minmax(0, 1fr))">
            ${cells}
          </div>
        </section>
      `;
    }).join("");

    const topLine = elements.coverTopLine.value.trim() || elements.bookName.value.trim() || "DEKIRUノート";
    const mainTitle = elements.coverMainTitle.value.trim() || "解き直しノート";
    const printedName = elements.coverName.value.trim();
    const first = data.problems[0].label;
    const last = data.problems[data.problems.length - 1].label;
    const includeFooter = showCoverFooter(data);
    const footerMarkup = includeFooter ? `
      <footer class="cover-footer">
        <section class="footer-box"><h2>メモ</h2><div class="memo-lines"><div class="memo-line"></div><div class="memo-line"></div><div class="memo-line"></div><div class="memo-line"></div></div></section>
        <section class="footer-box"><h2>シールのルール</h2><div class="rules-body">${coverRulesMarkup()}</div><div class="name-line"><span>名前</span><span class="name-value">${escapeHtml(printedName)}</span></div></section>
      </footer>` : "";

    return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(mainTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    @page { size: A4 portrait; margin: 0; }
    html, body { margin: 0; min-height: 100%; color: #263a35; font-family: "Yu Gothic", "Hiragino Kaku Gothic ProN", sans-serif; }
    body { background: #eef2f0; }
    .print-toolbar { position: sticky; z-index: 5; top: 0; display: flex; gap: 10px; justify-content: center; padding: 12px; background: #243f39; }
    .print-toolbar button { min-height: 40px; padding: 0 20px; border: 0; border-radius: 999px; color: #17372f; background: #f1c66d; font: inherit; font-weight: 800; cursor: pointer; }
    .print-toolbar span { align-self: center; color: white; font-size: 13px; }
    .page { width: 210mm; height: 297mm; margin: 16px auto; padding: 10mm 6mm 8mm 12mm; overflow: hidden; background: white; box-shadow: 0 10px 35px rgba(29, 54, 47, .18); }
    .page-inner { display: flex; flex-direction: column; height: 100%; min-height: 0; }
    .cover-header { flex: none; text-align: center; }
    .top-line { margin: 0; color: #52645e; font-size: 10pt; font-weight: 700; letter-spacing: .08em; }
    h1 { margin: 2.2mm 0 0; color: #285f54; font-size: 21pt; line-height: 1.25; letter-spacing: .04em; }
    .catchcopy { margin: 1.4mm 0 0; color: #bd742e; font-size: 9.5pt; font-weight: 800; letter-spacing: .06em; }
    .color-legend { display: flex; gap: 1.5mm; justify-content: center; margin-top: 1.5mm; }
    .color-legend span { padding: .7mm 1.8mm; border: .25mm solid transparent; border-radius: 999px; font-size: 6pt; font-weight: 800; }
    .unit-color-mode { padding: 1mm 2.6mm; border: .25mm solid #c6d7d1; border-radius: 999px; color: #476159; background: #f3f8f6; font-size: 6.8pt; font-weight: 800; }
    .unit-list { display: flex; flex: 1; flex-direction: column; gap: 1.8mm; min-height: 0; margin-top: 2.5mm; }
    .unit { display: flex; flex-direction: column; min-height: 0; }
    .unit-heading { display: flex; flex: none; align-items: center; justify-content: space-between; height: 6mm; padding: 0 1mm; }
    .unit-heading strong { color: #3b514b; font-size: 9pt; }
    .progress-grid { display: grid; flex: 1; min-height: 0; gap: 1.1mm; }
    .progress-cell { min-width: 0; min-height: 0; overflow: hidden; border: .3mm solid var(--cell-border, #aab8b3); border-radius: 1.4mm; background: var(--cell-bg, #f7f8f8); }
    .cell-top { position: relative; height: 58%; border-bottom: .25mm solid rgba(74, 91, 85, .38); }
    .cell-bottom { height: 42%; background: rgba(255,255,255,.18); }
    .cell-label { position: absolute; top: .7mm; left: 1.3mm; display: flex; gap: 2.5mm; align-items: flex-start; line-height: 1; }
    .problem-no { color: var(--cell-ink, #263a35); font-family: Consolas, "Yu Gothic", monospace; font-size: 7.8pt; font-weight: 900; }
    .date-mark { color: #7c8b86; font-size: 7pt; }
    .cover-footer { display: grid; flex: none; grid-template-columns: 1.25fr 1fr; gap: 3mm; height: 34mm; margin-top: 3mm; }
    .footer-box { min-width: 0; padding: 2.3mm 3mm; border: .3mm solid #aebbb7; border-radius: 2mm; }
    .footer-box h2 { margin: 0; color: #466159; font-size: 8pt; }
    .memo-lines, .rules-body { margin-top: 1.6mm; }
    .memo-line, .write-line { height: 5.6mm; border-bottom: .22mm solid #c4cdc9; }
    .rule-text { min-height: 5.3mm; padding: .5mm 0; border-bottom: .22mm solid #d1d8d5; font-size: 7pt; line-height: 1.45; }
    .name-line { display: flex; gap: 2mm; align-items: flex-end; margin-top: 2mm; color: #52635e; font-size: 7.5pt; }
    .name-value { flex: 1; min-height: 5mm; padding: 0 1mm 1mm; border-bottom: .25mm solid #71817c; color: #263a35; font-size: 9pt; }
    @media print {
      html, body, .page, .progress-cell, .cell-top, .cell-bottom, .unit-color-mode, .color-legend span {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body { background: white; }
      .print-toolbar { display: none; }
      .page { margin: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="print-toolbar"><button type="button" onclick="window.print()">印刷・PDF保存</button><span>印刷設定はA4・倍率100%にしてください</span></div>
  <main class="page">
    <div class="page-inner">
      <header class="cover-header">
        <p class="top-line">${escapeHtml(topLine)}</p>
        <h1>${escapeHtml(mainTitle)}</h1>
        <p class="catchcopy">できた！を、ひと目で。</p>
        ${coverLegendMarkup}
      </header>
      <div class="unit-list">${unitMarkup}</div>
      ${footerMarkup}
    </div>
  </main>
</body>
</html>`;
  }

  function safeCoverFileName() {
    const number = startNumberInfo();
    const items = sortedItems();
    const first = number.valid && items.length ? Core.outputName(number.raw, 0).replace(".png", "") : "cover";
    const last = number.valid && items.length ? Core.outputName(number.raw, items.length - 1).replace(".png", "") : "cover";
    return `DEKIRU_cover_${first}-${last}.html`;
  }

  function openCoverPreview() {
    try {
      const html = buildCoverHtml();
      const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      const opened = window.open(url, "_blank");
      if (!opened) throw new Error("新しいタブを開けませんでした。ブラウザのポップアップ設定を確認してください。");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      elements.coverMessage.classList.remove("error");
      elements.coverMessage.textContent = "表紙を新しいタブで開きました。印刷ボタンからPDF保存できます。";
    } catch (error) {
      elements.coverMessage.classList.add("error");
      elements.coverMessage.textContent = error.message;
    }
  }

  function downloadCoverHtml() {
    try {
      const html = buildCoverHtml();
      downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), safeCoverFileName());
      elements.coverMessage.classList.remove("error");
      elements.coverMessage.textContent = "表紙HTMLを保存しました。";
    } catch (error) {
      elements.coverMessage.classList.add("error");
      elements.coverMessage.textContent = error.message;
    }
  }

  function notebookData() {
    const number = startNumberInfo();
    const items = sortedItems();
    const ranges = unitRanges(number, items.length);
    if (!number.valid || items.length === 0 || !ranges.valid) {
      return { valid: false, problems: [] };
    }

    const problems = items.map((item, index) => {
      const numericNumber = Number(number.raw) + index;
      const meta = metaFor(item);
      return {
        item,
        label: Core.outputName(number.raw, index).replace(".png", ""),
        unit: unitForNumber(numericNumber, ranges.ranges) || "問題一覧",
        grade: meta.grade || elements.gradeName.value.trim() || "学年未設定",
        category: meta.category.trim(),
        title: meta.title.trim(),
        target: meta.target.trim(),
        allowed: meta.allowed.trim(),
        difficulty: meta.difficulty.trim(),
        hint: meta.hint.trim(),
      };
    });
    return { valid: true, problems };
  }

  function renderNotebookBuilder() {
    const data = notebookData();
    elements.notebookLocked.hidden = data.valid;
    elements.notebookContent.hidden = !data.valid;
    elements.notebookPreviewButton.disabled = !data.valid || state.busy;
    elements.notebookDownloadButton.disabled = !data.valid || state.busy;
    elements.notebookIncludeCover.disabled = state.busy;
    if (!data.valid) {
      elements.notebookRange.textContent = "—";
      elements.notebookLayoutNote.textContent = "①の画像、②の開始番号、④の単元区切りを確認してください。";
      return;
    }
    const first = data.problems[0].label;
    const last = data.problems[data.problems.length - 1].label;
    const coverPages = elements.notebookIncludeCover.checked ? 1 : 0;
    const totalPages = (data.problems.length * 2) + coverPages;
    elements.notebookRange.textContent = `${first}～${last}｜${data.problems.length}問・全${totalPages}ページ`;
    elements.notebookLayoutNote.textContent = elements.notebookIncludeCover.checked
      ? "表紙を1ページ目に置き、各問題を記録用の左ページと演習用の右ページへ配置します。"
      : "各問題を、記録用の左ページと演習用の右ページへ配置します。";
  }

  function updateNotebookProgress(completed, total, label) {
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
    elements.notebookProgressBar.style.width = `${percentage}%`;
    elements.notebookProgressText.textContent = label || `${completed} / ${total}枚を準備しました`;
  }

  function bytesToDataUrl(bytes) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(reader.result), { once: true });
      reader.addEventListener("error", () => reject(new Error("画像データを読み込めませんでした。")), { once: true });
      reader.readAsDataURL(new Blob([bytes], { type: "image/png" }));
    });
  }

  async function notebookImageSource(item) {
    if (state.notebookImageCache.has(item.selectedIndex)) {
      return state.notebookImageCache.get(item.selectedIndex);
    }
    const source = await bytesToDataUrl(await blobToPng(item.file));
    state.notebookImageCache.set(item.selectedIndex, source);
    return source;
  }

  function difficultyLabel(value) {
    const count = Number(value);
    return Number.isInteger(count) && count > 0 ? "★".repeat(Math.min(count, 5)) : "";
  }

  function notebookHistoryTable() {
    const dateCells = Array.from({ length: 8 }, () => '<td><span class="record-mark">／</span></td>').join("");
    const resultCells = Array.from({ length: 8 }, () => "<td></td>").join("");
    const timeCells = Array.from({ length: 8 }, () => '<td><span class="record-mark">：</span></td>').join("");
    return `<table class="history-table" aria-label="解き直し記録">
      <tbody>
        <tr class="date-row"><th>日付</th>${dateCells}</tr>
        <tr class="result-row"><th>出来</th>${resultCells}</tr>
        <tr class="time-row"><th>時間</th>${timeCells}</tr>
      </tbody>
    </table>`;
  }

  function notebookLevelClass(category) {
    const value = String(category || "");
    if (value.includes("最高水準")) return "level-high";
    if (value.includes("標準")) return "level-standard";
    return "level-neutral";
  }

  function notebookHeaderMarkup(problem, compact = false) {
    const selected = selectedNotebookFields();
    const title = selected.has("title") && problem.title ? problem.title : "";
    const details = [
      selected.has("unit") ? problem.unit : "",
      selected.has("grade") ? problem.grade : "",
      selected.has("category") ? problem.category : "",
    ].filter(Boolean).join("・");
    const timeChips = [
      selected.has("target") && problem.target ? `<span>目標 ${escapeHtml(problem.target)}</span>` : "",
      selected.has("allowed") && problem.allowed ? `<span>許容 ${escapeHtml(problem.allowed)}</span>` : "",
      selected.has("difficulty") && difficultyLabel(problem.difficulty) ? `<span class="difficulty">${difficultyLabel(problem.difficulty)}</span>` : "",
    ].filter(Boolean).join("");
    const titleBlock = title || details
      ? `<div>${title ? `<strong>${escapeHtml(title)}</strong>` : ""}${details ? `<small>${escapeHtml(details)}</small>` : ""}</div>`
      : "";
    return `<header class="page-header ${compact ? "compact" : ""}">
      <div class="page-title"><span class="number ${selected.has("category") ? notebookLevelClass(problem.category) : "level-neutral"}">${escapeHtml(problem.label)}</span>${titleBlock}</div>
      ${timeChips ? `<div class="time-chips">${timeChips}</div>` : ""}
    </header>`;
  }

  function notebookPageMarkup(problem) {
    const hint = selectedNotebookFields().has("hint") && problem.hint
      ? `<aside class="hint-box"><strong>ヒント</strong><span>${escapeHtml(problem.hint)}</span></aside>`
      : "";
    return `<section class="page left-page">
      <div class="page-inner">
        ${notebookHeaderMarkup(problem)}
        ${notebookHistoryTable()}
        <div class="left-problem"><img data-image="${escapeHtml(problem.label)}" alt="問題 ${escapeHtml(problem.label)}" /></div>
        ${hint}
        <footer class="page-footer"><span>DEKIRUノート</span><span>${escapeHtml(problem.label)}・記録</span></footer>
      </div>
    </section>
    <section class="page right-page">
      <div class="page-inner">
        ${notebookHeaderMarkup(problem, true)}
        <div class="answer-area">
          <div class="right-problem"><img data-image="${escapeHtml(problem.label)}" alt="問題 ${escapeHtml(problem.label)}" /></div>
        </div>
        <footer class="page-footer"><span>DEKIRUノート</span><span>${escapeHtml(problem.label)}・演習</span></footer>
      </div>
    </section>`;
  }

  function notebookCoverPageMarkup() {
    const data = coverData();
    if (!data.valid) throw new Error("表紙の問題番号と単元区切りを確認してください。");

    const coverLegend = activeColorDefinitions().map(({ label, color }) => {
      const tone = toneForColor(color);
      return `<span style="background:${tone.background};border-color:${tone.border};color:${tone.ink}">${escapeHtml(label)}</span>`;
    }).join("");
    const colorModeLabel = { grade: "学年別", difficulty: "難易度別", category: "分類別", custom: "指定色" }[elements.coverColorMode.value] || "";
    const units = data.groups.map((group) => {
      const cells = group.problems.map((problem) => `
        <div class="progress-cell" style="${coverToneStyle(problem)}">
          <div class="cell-top"><div class="cell-label"><span class="problem-no">${escapeHtml(problem.label)}</span><span class="date-mark">／</span></div></div>
          <div class="cell-bottom"></div>
        </div>
      `).join("");
      return `
        <section class="unit" style="--unit-rows:${group.rows}; flex:${group.rows} 1 0">
          <div class="unit-heading">
            <strong>${escapeHtml(group.unit)}</strong>
            ${colorModeLabel ? `<span class="unit-color-mode">${colorModeLabel}</span>` : ""}
          </div>
          <div class="progress-grid" style="grid-template-columns:repeat(${data.columns}, minmax(0, 1fr)); grid-template-rows:repeat(${group.rows}, minmax(0, 1fr))">
            ${cells}
          </div>
        </section>
      `;
    }).join("");
    const topLine = elements.coverTopLine.value.trim() || elements.bookName.value.trim() || "DEKIRUノート";
    const mainTitle = elements.coverMainTitle.value.trim() || "解き直しノート";
    const printedName = elements.coverName.value.trim();
    const footer = showCoverFooter(data) ? `
      <footer class="cover-footer">
        <section class="footer-box"><h2>メモ</h2><div class="memo-lines"><div class="memo-line"></div><div class="memo-line"></div><div class="memo-line"></div><div class="memo-line"></div></div></section>
        <section class="footer-box"><h2>シールのルール</h2><div class="rules-body">${coverRulesMarkup()}</div><div class="name-line"><span>名前</span><span class="name-value">${escapeHtml(printedName)}</span></div></section>
      </footer>` : "";

    return `<section class="page cover-page">
      <div class="page-inner">
        <header class="cover-header">
          <p class="top-line">${escapeHtml(topLine)}</p>
          <h1>${escapeHtml(mainTitle)}</h1>
          <p class="catchcopy">できた！を、ひと目で。</p>
          ${coverLegend ? `<div class="color-legend">${coverLegend}</div>` : ""}
        </header>
        <div class="unit-list">${units}</div>
        ${footer}
      </div>
    </section>`;
  }

  async function buildNotebookHtml() {
    const data = notebookData();
    if (!data.valid) throw new Error("問題画像と問題情報を確認してください。");

    const imageSources = {};
    for (let index = 0; index < data.problems.length; index += 1) {
      const problem = data.problems[index];
      updateNotebookProgress(index, data.problems.length, `${problem.label}.png を準備しています…`);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      imageSources[problem.label] = await notebookImageSource(problem.item);
      updateNotebookProgress(index + 1, data.problems.length);
    }

    const coverPage = elements.notebookIncludeCover.checked ? notebookCoverPageMarkup() : "";
    const pages = `${coverPage}${data.problems.map(notebookPageMarkup).join("")}`;
    const bookName = elements.bookName.value.trim() || "DEKIRUノート";
    const chapterName = elements.chapterName.value.trim() || "解き直しノート";
    const encodedSources = JSON.stringify(imageSources).replaceAll("<", "\\u003c");

    return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(chapterName)} 解き直しノート</title>
  <style>
    * { box-sizing: border-box; }
    @page { size: A4 portrait; margin: 0; }
    html, body { margin: 0; color: #263a35; font-family: "Yu Gothic", "Hiragino Kaku Gothic ProN", sans-serif; }
    body { background: #edf1ef; }
    .print-toolbar { position: sticky; z-index: 10; top: 0; display: flex; gap: 12px; justify-content: center; align-items: center; padding: 12px; background: #243f39; }
    .print-toolbar button { min-height: 40px; padding: 0 22px; border: 0; border-radius: 999px; color: #17372f; background: #f1c66d; font: inherit; font-weight: 800; cursor: pointer; }
    .print-toolbar span { color: white; font-size: 12px; }
    .page { position: relative; width: 210mm; height: 297mm; margin: 16px auto; padding: 9mm 8mm 7mm; overflow: hidden; break-after: page; background: white; box-shadow: 0 10px 35px rgba(29,54,47,.18); }
    .page.left-page { padding-right: 18mm; }
    .page.right-page { padding-left: 18mm; }
    .page.cover-page { padding: 10mm 6mm 8mm 12mm; }
    .page:last-of-type { break-after: auto; }
    .page-inner { display: flex; flex-direction: column; height: 100%; min-height: 0; }
    .cover-page .cover-header { flex: none; text-align: center; }
    .cover-page .top-line { margin: 0; color: #52645e; font-size: 10pt; font-weight: 700; letter-spacing: .08em; }
    .cover-page h1 { margin: 2.2mm 0 0; color: #285f54; font-size: 21pt; line-height: 1.25; letter-spacing: .04em; }
    .cover-page .catchcopy { margin: 1.4mm 0 0; color: #bd742e; font-size: 9.5pt; font-weight: 800; letter-spacing: .06em; }
    .cover-page .color-legend { display: flex; gap: 1.5mm; justify-content: center; margin-top: 1.5mm; }
    .cover-page .color-legend span { padding: .7mm 1.8mm; border: .25mm solid transparent; border-radius: 999px; font-size: 6pt; font-weight: 800; }
    .cover-page .unit-color-mode { padding: 1mm 2.6mm; border: .25mm solid #c6d7d1; border-radius: 999px; color: #476159; background: #f3f8f6; font-size: 6.8pt; font-weight: 800; }
    .cover-page .unit-list { display: flex; flex: 1; flex-direction: column; gap: 1.8mm; min-height: 0; margin-top: 2.5mm; }
    .cover-page .unit { display: flex; flex-direction: column; min-height: 0; }
    .cover-page .unit-heading { display: flex; flex: none; align-items: center; justify-content: space-between; height: 6mm; padding: 0 1mm; }
    .cover-page .unit-heading strong { color: #3b514b; font-size: 9pt; }
    .cover-page .progress-grid { display: grid; flex: 1; min-height: 0; gap: 1.1mm; }
    .cover-page .progress-cell { min-width: 0; min-height: 0; overflow: hidden; border: .3mm solid var(--cell-border, #aab8b3); border-radius: 1.4mm; background: var(--cell-bg, #f7f8f8); }
    .cover-page .cell-top { position: relative; height: 58%; border-bottom: .25mm solid rgba(74, 91, 85, .38); }
    .cover-page .cell-bottom { height: 42%; background: rgba(255,255,255,.18); }
    .cover-page .cell-label { position: absolute; top: .7mm; left: 1.3mm; display: flex; gap: 2.5mm; align-items: flex-start; line-height: 1; }
    .cover-page .problem-no { color: var(--cell-ink, #263a35); font-family: Consolas, "Yu Gothic", monospace; font-size: 7.8pt; font-weight: 900; }
    .cover-page .date-mark { color: #7c8b86; font-size: 7pt; }
    .cover-page .cover-footer { display: grid; flex: none; grid-template-columns: 1.25fr 1fr; gap: 3mm; height: 34mm; margin-top: 3mm; }
    .cover-page .footer-box { min-width: 0; padding: 2.3mm 3mm; border: .3mm solid #aebbb7; border-radius: 2mm; }
    .cover-page .footer-box h2 { margin: 0; color: #466159; font-size: 8pt; }
    .cover-page .memo-lines, .cover-page .rules-body { margin-top: 1.6mm; }
    .cover-page .memo-line, .cover-page .write-line { height: 5.6mm; border-bottom: .22mm solid #c4cdc9; }
    .cover-page .rule-text { min-height: 5.3mm; padding: .5mm 0; border-bottom: .22mm solid #d1d8d5; font-size: 7pt; line-height: 1.45; }
    .cover-page .name-line { display: flex; gap: 2mm; align-items: flex-end; margin-top: 2mm; color: #52635e; font-size: 7.5pt; }
    .cover-page .name-value { flex: 1; min-height: 5mm; padding: 0 1mm 1mm; border-bottom: .25mm solid #71817c; color: #263a35; font-size: 9pt; }
    .page-header { display: flex; flex: none; gap: 4mm; align-items: center; justify-content: space-between; min-height: 17mm; padding-bottom: 2mm; border-bottom: .35mm solid #7fa69b; }
    .page-header.compact { min-height: 15mm; }
    .page-title { display: flex; min-width: 0; gap: 3mm; align-items: center; }
    .page-title .number { display: grid; flex: none; place-items: center; min-width: 20mm; height: 12mm; padding: 0 2.5mm; border: .45mm solid #7fa69b; border-radius: 2mm; color: #285f54; background: white; font-family: Consolas, monospace; font-size: 15pt; font-weight: 900; }
    .page-title .number.level-standard { border-color: #dfa13e; color: #815411; }
    .page-title .number.level-high { border-color: #d17496; color: #863a58; }
    .page-title .number.level-neutral { border-color: #7fa69b; color: #285f54; }
    .page-title div { min-width: 0; }
    .page-title strong, .page-title small { display: block; }
    .page-title strong { overflow: hidden; font-size: 11pt; text-overflow: ellipsis; white-space: nowrap; }
    .page-title small { margin-top: .7mm; color: #61716c; font-size: 7pt; }
    .time-chips { display: flex; flex: none; gap: 1.5mm; align-items: center; }
    .time-chips span { padding: 1.2mm 2mm; border: .25mm solid #cad8d3; border-radius: 999px; color: #415b53; background: #f6faf8; font-size: 7pt; font-weight: 700; }
    .time-chips .difficulty { color: #bd742e; }
    .history-table { width: 100%; margin-top: 3mm; table-layout: fixed; border-collapse: collapse; }
    .history-table th, .history-table td { border: .25mm solid #9eada8; }
    .history-table th { width: 12mm; color: #4a625b; background: #eef5f2; font-size: 7pt; }
    .history-table td { padding: 0; text-align: center; vertical-align: middle; }
    .history-table .date-row { height: 7mm; }
    .history-table .result-row { height: 19mm; }
    .history-table .time-row { height: 7mm; }
    .record-mark { display: inline-block; color: #82908b; font-size: 10pt; line-height: 1; }
    .left-problem { display: flex; flex: 1; min-height: 0; align-items: flex-start; justify-content: center; padding: 5mm 1mm 2mm; overflow: hidden; }
    .left-problem img { display: block; max-width: 100%; max-height: 190mm; object-fit: contain; }
    .hint-box { display: flex; flex: none; gap: 3mm; min-height: 10mm; align-items: center; margin-top: 2mm; padding: 2mm 3mm; border: .25mm solid #d9c58f; border-radius: 2mm; color: #644f2f; background: #fffaf0; font-size: 7.5pt; }
    .hint-box strong { flex: none; color: #a46c22; }
    .answer-area { position: relative; flex: 1; min-height: 0; margin-top: 3mm; overflow: hidden; background-image: repeating-linear-gradient(to bottom, transparent 0, transparent calc(7mm - .25mm), #bac6c2 calc(7mm - .25mm), #bac6c2 7mm); background-position: 0 0; background-size: 100% 7mm; }
    .right-problem { display: flex; width: 100%; min-height: 26mm; align-items: flex-start; justify-content: center; padding: 2.5mm 2mm 3.5mm; background: white; }
    .right-problem img { display: block; max-width: 100%; max-height: 96mm; object-fit: contain; }
    .page-footer { display: flex; flex: none; justify-content: space-between; height: 6mm; align-items: flex-end; padding-top: 1.5mm; color: #7a8883; font-size: 6.5pt; }
    @media print {
      * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body { background: white; }
      .print-toolbar { display: none; }
      .page { margin: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="print-toolbar"><button type="button" onclick="window.print()">印刷・PDF保存</button><span>${escapeHtml(bookName)}｜A4・倍率100％・両面印刷（長辺とじ）${elements.notebookIncludeCover.checked ? "・表紙付き" : ""}</span></div>
  ${pages}
  <script>
    const imageSources = ${encodedSources};
    for (const image of document.querySelectorAll("img[data-image]")) image.src = imageSources[image.dataset.image] || "";
  <\/script>
</body>
</html>`;
  }

  function safeNotebookFileName() {
    const data = notebookData();
    if (!data.valid) return "DEKIRU_notebook.html";
    const first = data.problems[0].label;
    const last = data.problems[data.problems.length - 1].label;
    return `DEKIRU_notebook_${first}-${last}.html`;
  }

  function showNotebookPreparingPage(previewWindow) {
    const target = elements.notebookIncludeCover.checked ? "表紙と解き直しページ" : "解き直しページ";
    previewWindow.document.open();
    previewWindow.document.write(`<!doctype html>
      <html lang="ja"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>DEKIRUノートを作成中</title>
      <style>
        *{box-sizing:border-box}body{display:grid;min-height:100vh;margin:0;place-items:center;color:#294d44;background:#edf3f0;font-family:"Yu Gothic","Hiragino Kaku Gothic ProN",sans-serif}
        main{width:min(520px,calc(100% - 40px));padding:42px 32px;border:1px solid #c9ddd5;border-radius:22px;background:white;box-shadow:0 18px 50px rgba(34,73,63,.14);text-align:center}
        .mark{display:grid;width:54px;height:54px;margin:0 auto 20px;place-items:center;border-radius:50%;color:white;background:#2e6d5f;font-weight:900;animation:pulse 1.25s ease-in-out infinite}
        h1{margin:0;font-size:1.35rem}p{margin:12px 0 0;color:#64756f;font-size:.92rem;line-height:1.75}@keyframes pulse{50%{transform:scale(.92);opacity:.65}}
      </style></head><body><main><div class="mark">作成中</div><h1>${target}を準備しています</h1><p>画像を読み込み、印刷用のページにまとめています。<br />このタブはそのままでお待ちください。</p></main></body></html>`);
    previewWindow.document.close();
  }

  function showNotebookPreviewError(previewWindow, message) {
    if (!previewWindow || previewWindow.closed) return;
    previewWindow.document.title = "DEKIRUノートを作成できませんでした";
    previewWindow.document.body.innerHTML = `<main><div class="mark">!</div><h1>作成できませんでした</h1><p>${escapeHtml(message)}</p></main>`;
  }

  async function generateNotebook(mode) {
    if (state.busy) return;
    const previewWindow = mode === "preview" ? window.open("", "_blank") : null;
    if (mode === "preview" && !previewWindow) {
      elements.notebookMessage.classList.add("error");
      elements.notebookMessage.textContent = "新しいタブを開けませんでした。ポップアップ設定を確認してください。";
      return;
    }
    if (previewWindow) showNotebookPreparingPage(previewWindow);

    state.busy = true;
    elements.notebookMessage.classList.remove("error");
    elements.notebookMessage.textContent = "";
    elements.notebookProgressWrap.hidden = false;
    updateNotebookProgress(0, notebookData().problems.length, "解き直しノートの準備を始めます…");
    renderNotebookBuilder();
    try {
      const html = await buildNotebookHtml();
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      if (mode === "preview") {
        const url = URL.createObjectURL(blob);
        previewWindow.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 300000);
        elements.notebookMessage.textContent = "解き直しノートを新しいタブで開きました。";
      } else {
        downloadBlob(blob, safeNotebookFileName());
        elements.notebookMessage.textContent = "解き直しノートHTMLを保存しました。";
      }
      updateNotebookProgress(notebookData().problems.length, notebookData().problems.length, "全ページの準備ができました。");
    } catch (error) {
      console.error(error);
      showNotebookPreviewError(previewWindow, error.message);
      elements.notebookMessage.classList.add("error");
      elements.notebookMessage.textContent = `作成できませんでした：${error.message}`;
    } finally {
      state.busy = false;
      renderNotebookBuilder();
    }
  }

  function difficultyOptions(selected) {
    const choices = ["", "1", "2", "3", "4", "5"];
    return choices.map((choice) => {
      const label = choice ? `★${choice}` : "未設定";
      return `<option value="${choice}" ${choice === selected ? "selected" : ""}>${label}</option>`;
    }).join("");
  }

  function colorNumberOptions(selected) {
    const choices = ["", "1", "2", "3", "4", "5"];
    return choices.map((choice) => {
      const label = choice || "未設定";
      return `<option value="${choice}" ${choice === selected ? "selected" : ""}>${label}</option>`;
    }).join("");
  }

  function renderProblemInfo() {
    renderNotebookInfoPreview();
    const number = startNumberInfo();
    const items = sortedItems();
    const hasFiles = items.length > 0;
    const simpleMode = selectedNotebookFields().size === 0;
    ensureInitialUnit(number, hasFiles);

    elements.csvButton.disabled = !hasFiles || state.busy;
    elements.csvInput.disabled = !hasFiles;
    elements.csvImportLabel.classList.toggle("is-disabled", !hasFiles);
    elements.csvImportLabel.setAttribute("aria-disabled", String(!hasFiles));
    elements.csvRequirement.textContent = hasFiles
      ? simpleMode
        ? "問題番号だけで作る場合は、CSVを使わずに⑤へ進めます。"
        : `${items.length}枚分の入力用CSVをダウンロード・読み込みできます。`
      : "入力用CSVは、①で追加した画像の枚数に合わせて作られます。解き直しページの掲載イメージは、画像を追加する前でも確認できます。";
    if (!hasFiles) {
      elements.unitList.innerHTML = "";
      elements.problemTableBody.innerHTML = "";
      elements.csvMessage.textContent = "";
      renderCoverColorControls();
      renderCoverBuilder();
      renderNotebookBuilder();
      return;
    }

    const result = unitRanges(number, items.length);
    const displayUnits = result.valid
      ? result.ranges
      : [...state.units].sort((a, b) => Number(a.start) - Number(b.start));
    elements.unitError.textContent = result.error;
    elements.addUnitButton.disabled = state.busy || !number.valid || state.units.length >= items.length;
    elements.csvButton.disabled = state.busy || !number.valid;
    elements.csvButton.title = state.busy
      ? "ほかの処理が終わるまでお待ちください。"
      : number.valid
        ? ""
        : "②で開始番号を確認してください。";
    elements.csvRequirement.textContent = !number.valid
      ? "②で開始番号を確認すると、入力用CSVをダウンロードできます。"
      : simpleMode
        ? "問題番号だけで作る場合は、CSVを使わずに⑤へ進めます。"
        : result.valid
          ? `${items.length}枚分の入力用CSVをダウンロード・読み込みできます。`
          : `${items.length}枚分の入力用CSVをダウンロードできます。単元区切りは未確定のため、単元はCSVへ入力してください。`;

    const endLookup = new Map(result.ranges.map((unit) => [unit.id, unit.end]));
    elements.unitList.innerHTML = displayUnits.map((unit) => `
      <div class="unit-row" data-unit-id="${unit.id}">
        <input data-field="start" type="text" inputmode="numeric" value="${escapeHtml(unit.start)}" aria-label="単元の開始番号" />
        <span class="unit-end">${endLookup.has(unit.id) ? escapeHtml(String(endLookup.get(unit.id)).padStart(number.raw.length, "0")) : "—"}</span>
        <input data-field="title" type="text" value="${escapeHtml(unit.title)}" placeholder="例：6. 1次方程式" aria-label="単元名" />
        <button class="remove-unit" type="button" aria-label="この単元を削除" ${state.units.length === 1 ? "disabled" : ""}>×</button>
      </div>
    `).join("");

    if (!number.valid) {
      elements.problemRange.textContent = "開始番号を確認";
      elements.problemTableBody.innerHTML = "";
      renderCoverColorControls();
      renderCoverBuilder();
      renderNotebookBuilder();
      return;
    }

    const firstLabel = Core.outputName(number.raw, 0).replace(".png", "");
    const lastLabel = Core.outputName(number.raw, items.length - 1).replace(".png", "");
    elements.problemRange.textContent = `${firstLabel}～${lastLabel}・${items.length}問`;

    elements.problemTableBody.innerHTML = items.map((item, index) => {
      const problemNumber = Number(number.raw) + index;
      const numberLabel = Core.outputName(number.raw, index).replace(".png", "");
      const imageName = Core.outputName(number.raw, index);
      const unitName = result.valid ? unitForNumber(problemNumber, result.ranges) : "";
      const meta = metaFor(item);
      const grade = meta.grade || elements.gradeName.value.trim();
      const colorProblem = { grade, category: meta.category, difficulty: meta.difficulty, colorNumber: meta.colorNumber };
      const tone = toneForColor(coverColorForProblem(colorProblem));
      const coloredSelectStyle = state.problemCsvLoaded
        ? `style="background:${tone.background};border-color:${tone.border};color:${tone.ink}"`
        : "";
      const gradeStyle = elements.coverColorMode.value === "grade" ? coloredSelectStyle : "";
      const difficultyStyle = elements.coverColorMode.value === "difficulty" ? coloredSelectStyle : "";
      const categoryStyle = elements.coverColorMode.value === "category" ? coloredSelectStyle : "";
      const colorNumberCell = elements.coverColorMode.value === "custom"
        ? `<td><select data-meta-field="colorNumber" aria-label="問題 ${escapeHtml(numberLabel)} の色番号" ${coloredSelectStyle}>${colorNumberOptions(meta.colorNumber)}</select></td>`
        : "";
      return `
        <tr data-item-id="${item.selectedIndex}">
          <td>${escapeHtml(numberLabel)}</td>
          <td>${escapeHtml(imageName)}</td>
          <td>${escapeHtml(unitName || "—")}</td>
          <td class="grade-cell"><select data-meta-field="grade" aria-label="問題 ${escapeHtml(numberLabel)} の学年" ${gradeStyle}>${gradeOptions(grade)}</select></td>
          <td><select data-meta-field="category" aria-label="問題 ${escapeHtml(numberLabel)} の分類" ${categoryStyle}>${categoryOptions(meta.category)}</select></td>
          <td><input class="title-input" data-meta-field="title" type="text" value="${escapeHtml(meta.title)}" aria-label="問題 ${escapeHtml(numberLabel)} のタイトル" /></td>
          <td><input class="time-input" data-meta-field="target" type="text" value="${escapeHtml(meta.target)}" placeholder="3:00" aria-label="問題 ${escapeHtml(numberLabel)} の目標時間" /></td>
          <td><input class="time-input" data-meta-field="allowed" type="text" value="${escapeHtml(meta.allowed)}" placeholder="5:00" aria-label="問題 ${escapeHtml(numberLabel)} の許容時間" /></td>
          <td><select data-meta-field="difficulty" aria-label="問題 ${escapeHtml(numberLabel)} の難易度" ${difficultyStyle}>${difficultyOptions(meta.difficulty)}</select></td>
          ${colorNumberCell}
          <td><input class="hint-input" data-meta-field="hint" type="text" value="${escapeHtml(meta.hint)}" aria-label="問題 ${escapeHtml(numberLabel)} のヒント" /></td>
        </tr>
      `;
    }).join("");
    renderCoverColorControls();
    renderCoverBuilder();
    renderNotebookBuilder();
  }

  function render() {
    const number = startNumberInfo();
    const items = sortedItems();
    const hasFiles = items.length > 0;

    elements.projectSaveButton.disabled = !hasFiles || state.busy;
    elements.projectOpenButton.disabled = state.busy;
    elements.projectFileInput.disabled = state.busy;

    elements.fileSummary.hidden = !hasFiles;
    elements.clearButton.disabled = !hasFiles || state.busy;
    elements.exportButton.disabled = !hasFiles || !number.valid || state.busy;

    if (!hasFiles) {
      cleanObjectUrls();
      elements.previewList.innerHTML = "";
      elements.fileSummary.textContent = "";
      elements.exportDescription.textContent = "画像を選択すると保存できます。";
      renderProblemInfo();
      return;
    }

    const pngCount = items.filter((item) => Core.extensionOf(item.file.name) === "png").length;
    const conversionCount = items.length - pngCount;
    const firstName = number.valid ? Core.outputName(number.raw, 0) : "—";
    const lastName = number.valid ? Core.outputName(number.raw, items.length - 1) : "—";
    elements.fileSummary.textContent = `${items.length}枚を準備します（PNGをそのまま：${pngCount}枚／PNGへ変換：${conversionCount}枚）`;
    elements.exportDescription.textContent = number.valid
      ? `${firstName} から ${lastName} まで、${items.length}枚を保存します。`
      : "開始番号を確認してください。";

    cleanObjectUrls();
    elements.previewList.innerHTML = items.map((item, index) => {
      const ext = Core.extensionOf(item.file.name).toUpperCase();
      const isPng = ext === "PNG";
      const url = URL.createObjectURL(item.file);
      state.objectUrls.push(url);
      const output = number.valid ? Core.outputName(number.raw, index) : "番号を確認してください";
      return `
        <article class="preview-row" role="listitem">
          <button class="thumb-wrap preview-image-button" type="button" data-preview-src="${url}" data-preview-name="${escapeHtml(item.file.name)}" aria-label="${escapeHtml(item.file.name)}を拡大表示">
            <img src="${url}" alt="" onerror="this.remove(); this.parentElement.textContent='${escapeHtml(ext || "画像")}'" />
          </button>
          <div class="source-info">
            <span class="source-name" title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</span>
            <span class="source-meta">${formatBytes(item.file.size)}・${formatDate(item.file.lastModified)}</span>
          </div>
          <span class="arrow" aria-hidden="true">→</span>
          <div class="output-name"><strong title="${escapeHtml(output)}">${escapeHtml(output)}</strong></div>
          <span class="format-badge ${isPng ? "keep" : ""}">${isPng ? "そのまま" : `${escapeHtml(ext)} → PNG`}</span>
        </article>
      `;
    }).join("");
    renderProblemInfo();
  }

  function addFiles(fileList) {
    if (state.busy) return;
    const files = Array.from(fileList || []);
    const accepted = files.filter(Core.isAcceptedImage);
    const rejected = files.length - accepted.length;

    const addedItems = [];
    for (const file of accepted) {
      const item = { file, selectedIndex: state.nextSelectedIndex };
      state.items.push(item);
      addedItems.push(item);
      state.nextSelectedIndex += 1;
    }

    if (accepted.length > 0 && state.problemCsvLoaded) {
      state.problemCsvLoaded = false;
      Object.values(state.coverColorAssignments).forEach((assignments) => assignments.clear());
    }

    if (rejected > 0) {
      elements.selectionMessage.textContent = `対応していないファイル ${rejected}件は読み込みませんでした。`;
    } else if (accepted.length > 0) {
      elements.selectionMessage.textContent = `${accepted.length}枚を追加しました。必要枚数追加できたら、次へ進みましょう。`;
    } else {
      elements.selectionMessage.textContent = "対応する画像が見つかりませんでした。";
    }

    elements.folderInput.value = "";
    elements.filesInput.value = "";
    elements.resultMessage.textContent = "";
    elements.csvImportMessage.textContent = "";
    elements.csvImportMessage.classList.remove("error");
    render();
    if (addedItems.length > 0) {
      requestPersistentStorage();
      persistAddedItems(addedItems);
    }
  }

  async function blobToPng(file) {
    const originalBytes = new Uint8Array(await file.arrayBuffer());
    const kind = Core.detectImageKind(originalBytes, file.name);
    if (kind === "png") return originalBytes;

    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (error) {
      if (kind !== "bmp") throw new Error("画像を読み込めませんでした。ファイルが破損していないか確認してください。");
    }

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) throw new Error("画像変換の準備に失敗しました。");

    if (bitmap) {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
    } else {
      const decoded = Core.readBmp(originalBytes.buffer);
      canvas.width = decoded.width;
      canvas.height = decoded.height;
      const imageData = new ImageData(decoded.pixels, decoded.width, decoded.height);
      context.putImageData(imageData, 0, 0);
    }

    const pngBlob = await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("PNGへの変換に失敗しました。"));
      }, "image/png");
    });
    return new Uint8Array(await pngBlob.arrayBuffer());
  }

  function updateProgress(completed, total, label) {
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
    elements.progressBar.style.width = `${percentage}%`;
    elements.progressText.textContent = label || `${completed} / ${total}枚を処理しました`;
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function projectArchiveEntry(item) {
    const extension = Core.extensionOf(item.file.name).replace(/[^a-z0-9]/gi, "") || "bin";
    return `images/${String(item.selectedIndex).padStart(6, "0")}.${extension}`;
  }

  function projectFileName() {
    const source = elements.bookName.value.trim() || `problems_${elements.startNumber.value.trim() || "001"}`;
    const safeName = source.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/\s+/g, "_").slice(0, 48) || "project";
    const now = new Date();
    const date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    return `DEKIRU_${safeName}_${date}.dekiru`;
  }

  async function exportProjectFile() {
    if (state.items.length === 0 || state.busy) {
      setAutosaveStatus("画像を選ぶと作業データを保存できます", "error");
      return;
    }

    state.busy = true;
    setAutosaveStatus("作業データをまとめています…", "saving");
    render();
    try {
      const snapshot = projectSnapshot();
      const itemLookup = new Map(state.items.map((item) => [item.selectedIndex, item]));
      const entries = [];
      snapshot.items = snapshot.items.map((metadata) => {
        const item = itemLookup.get(metadata.selectedIndex);
        const archiveEntry = projectArchiveEntry(item);
        return { ...metadata, archiveEntry };
      });

      for (const metadata of snapshot.items) {
        const item = itemLookup.get(metadata.selectedIndex);
        entries.push({
          name: metadata.archiveEntry,
          data: new Uint8Array(await item.file.arrayBuffer()),
          date: new Date(item.file.lastModified || Date.now()),
        });
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      entries.unshift({
        name: "project.json",
        data: new TextEncoder().encode(JSON.stringify(snapshot, null, 2)),
        date: new Date(snapshot.savedAt),
      });
      downloadBlob(Core.makeZip(entries), projectFileName());
      setAutosaveStatus("作業データを端末へ保存しました");
    } catch (error) {
      console.error(error);
      setAutosaveStatus(`作業データを保存できません：${error.message}`, "error");
    } finally {
      state.busy = false;
      render();
    }
  }

  async function importProjectFile(file) {
    if (!file || state.busy) return;
    if (state.items.length > 0 && !window.confirm("現在の作業内容を、選んだ作業データで置き換えますか？")) {
      elements.projectFileInput.value = "";
      return;
    }

    state.busy = true;
    autosaveSuspended = true;
    setAutosaveStatus("作業データを開いています…", "saving");
    render();
    try {
      const archive = Core.readStoredZip(new Uint8Array(await file.arrayBuffer()));
      const metadataBytes = archive.get("project.json");
      if (!metadataBytes) throw new Error("作業内容を記録したファイルが見つかりません。");
      const project = validateProject(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(metadataBytes)));
      const restoredImages = new Map();
      for (const item of project.items) {
        if (!item.archiveEntry || !archive.has(item.archiveEntry)) {
          throw new Error(`「${item.name}」の画像データが見つかりません。`);
        }
        const data = archive.get(item.archiveEntry);
        const fileValue = new File([data], item.name, {
          type: item.type || "application/octet-stream",
          lastModified: Number(item.lastModified) || Date.now(),
        });
        restoredImages.set(item.selectedIndex, fileValue);
      }

      applyProjectSnapshot(project, restoredImages);
      pendingStoredProject = null;
      let storedLocally = false;
      if (autosaveAvailable) {
        try {
          await enqueuePersistence(replaceStoredProject);
          storedLocally = true;
        } catch (error) {
          console.error(error);
          setAutosaveStatus("作業データは開きましたが、自動保存できません", "error");
        }
      } else {
        setAutosaveStatus("作業データを開きました。終了前に再保存してください", "error");
      }
      if (storedLocally) setAutosaveStatus(`作業データを開きました・画像${state.items.length}枚`);
      requestPersistentStorage();
    } catch (error) {
      console.error(error);
      setAutosaveStatus(`作業データを開けません：${error.message}`, "error");
    } finally {
      autosaveSuspended = !autosaveAvailable;
      state.busy = false;
      elements.projectFileInput.value = "";
      render();
    }
  }

  async function exportZip() {
    const number = startNumberInfo();
    const items = sortedItems();
    if (!number.valid || items.length === 0 || state.busy) return;

    state.busy = true;
    elements.resultMessage.classList.remove("error");
    elements.resultMessage.textContent = "";
    elements.progressWrap.hidden = false;
    updateProgress(0, items.length, "変換を始めます…");
    render();

    try {
      const entries = [];
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        const targetName = Core.outputName(number.raw, index);
        updateProgress(index, items.length, `${targetName} を準備しています…`);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const data = await blobToPng(item.file);
        entries.push({ name: targetName, data, date: new Date(item.file.lastModified || Date.now()) });
        updateProgress(index + 1, items.length);
      }

      updateProgress(items.length, items.length, "ZIPにまとめています…");
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const zipBlob = Core.makeZip(entries);
      const first = Core.outputName(number.raw, 0).replace(/\.png$/, "");
      const last = Core.outputName(number.raw, items.length - 1).replace(/\.png$/, "");
      downloadBlob(zipBlob, `DEKIRU_note_${first}-${last}.zip`);
      elements.resultMessage.textContent = `${items.length}枚をZIPで保存しました。`;
    } catch (error) {
      console.error(error);
      elements.resultMessage.classList.add("error");
      elements.resultMessage.textContent = `保存できませんでした：${error.message}`;
    } finally {
      state.busy = false;
      updateProgress(items.length, items.length, "処理が終わりました。");
      render();
    }
  }

  function exportCsv() {
    const number = startNumberInfo();
    const items = sortedItems();
    const result = unitRanges(number, items.length);
    if (!number.valid || items.length === 0) {
      elements.csvMessage.textContent = "画像と開始番号を確認してください。";
      return;
    }

    const selected = selectedNotebookFields();
    const requestedHeaders = new Set(
      notebookFieldDefinitions
        .filter((field) => selected.has(field.id))
        .map((field) => field.header),
    );
    ["学年", "分類", "難易度", "色番号"].forEach((header) => requestedHeaders.add(header));

    const optionalHeaders = ["単元", "学年", "分類", "タイトル", "目標時間", "許容時間", "難易度", "色番号", "ヒント"];
    const settingHeaders = state.problemCsvLoaded
      ? ["ノート掲載項目", "表紙色分け", "表紙色"]
      : ["ノート掲載項目"];
    const headers = [
      "問題番号",
      "問題画像",
      "元画像",
      "教材名",
      "章",
      ...optionalHeaders.filter((header) => requestedHeaders.has(header)),
      ...settingHeaders,
    ];
    const modeLabel = state.problemCsvLoaded
      ? { none: "なし", grade: "学年", difficulty: "難易度", category: "分類", custom: "色番号" }[elements.coverColorMode.value]
      : "";
    const fieldLabel = notebookFieldDefinitions
      .filter((field) => selected.has(field.id))
      .map((field) => field.label)
      .join("、");
    const rows = items.map((item, index) => {
      const problemNumber = Number(number.raw) + index;
      const numberLabel = Core.outputName(number.raw, index).replace(".png", "");
      const meta = metaFor(item);
      const record = {
        "問題番号": numberLabel,
        "問題画像": `${numberLabel}.png`,
        "元画像": meta.sourceName || item.file.name,
        "教材名": elements.bookName.value.trim(),
        "章": elements.chapterName.value.trim(),
        "単元": result.valid ? unitForNumber(problemNumber, result.ranges) : "",
        "学年": meta.grade || elements.gradeName.value.trim(),
        "分類": meta.category,
        "タイトル": meta.title,
        "目標時間": meta.target,
        "許容時間": meta.allowed,
        "難易度": meta.difficulty,
        "色番号": meta.colorNumber,
        "ヒント": meta.hint,
        "ノート掲載項目": fieldLabel,
        "表紙色分け": modeLabel,
        "表紙色": state.problemCsvLoaded ? coverColorForProblem({
          grade: meta.grade || elements.gradeName.value.trim(),
          difficulty: meta.difficulty,
          category: meta.category,
          colorNumber: meta.colorNumber,
        }) : "",
      };
      return headers.map((header) => record[header] || "");
    });

    const first = Core.outputName(number.raw, 0).replace(".png", "");
    const last = Core.outputName(number.raw, items.length - 1).replace(".png", "");
    const csv = Core.makeCsv(headers, rows);
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `DEKIRU_problem_info_${first}-${last}.csv`);
    elements.csvMessage.textContent = `${first}～${last}の入力用CSVをダウンロードしました。${result.valid ? "" : "単元区切りが未確定のため、「単元」列はCSVへ入力してください。"}入力後、このページの「記入済みCSVを選ぶ」から読み込んでください。`;
  }

  function rowObjects(csvRows) {
    if (csvRows.length < 2) throw new Error("問題情報の行が見つかりません。");
    const headers = csvRows[0].map((value) => String(value).replace(/^\ufeff/, "").trim());
    if (!headers.includes("問題番号")) throw new Error("「問題番号」列が見つかりません。");
    return csvRows.slice(1)
      .filter((row) => row.some((value) => String(value).trim() !== ""))
      .map((row) => Object.fromEntries(headers.map((header, index) => [header, String(row[index] ?? "").trim()])));
  }

  async function importProblemCsv(file) {
    const items = sortedItems();
    if (items.length === 0) {
      elements.csvImportMessage.classList.add("error");
      elements.csvImportMessage.textContent = "入力内容を画像と照合するため、①で画像を追加してからCSVを選んでください。";
      return;
    }

    try {
      const records = rowObjects(Core.parseCsv(await file.text()));
      const byNumber = new Map();
      for (const record of records) {
        const rawNumber = record["問題番号"];
        if (!/^\d+$/.test(rawNumber)) throw new Error(`問題番号「${rawNumber || "空欄"}」を確認してください。`);
        const numericNumber = Number(rawNumber);
        if (byNumber.has(numericNumber)) throw new Error(`問題番号 ${rawNumber} が重複しています。`);
        byNumber.set(numericNumber, record);
      }

      const orderedNumbers = [...byNumber.keys()].sort((a, b) => a - b);
      if (orderedNumbers.length === 0) throw new Error("問題情報がありません。");
      const firstRecord = byNumber.get(orderedNumbers[0]);
      const importedFields = firstRecord["ノート掲載項目"];
      if (importedFields !== undefined) {
        const labels = new Set(String(importedFields).split(/[、,／/]/).map((value) => value.trim()).filter(Boolean));
        for (const input of elements.notebookFieldInputs) {
          const definition = notebookFieldDefinitions.find((field) => field.id === input.dataset.notebookField);
          input.checked = Boolean(definition && labels.has(definition.label));
        }
      }
      const importedMode = { "なし": "none", "色分けなし": "none", "学年": "grade", "難易度": "difficulty", "分類": "category", "色番号": "custom" }[firstRecord["表紙色分け"]];
      elements.coverColorMode.value = importedMode || elements.coverColorMode.value || "none";
      const legacyColors = defaultCoverColors.map((fallback, index) => {
        const importedColor = firstRecord[`色${index + 1}`];
        return /^#[0-9a-f]{6}$/i.test(importedColor || "") ? normalizeHex(importedColor) : fallback;
      });
      state.coverColorDefaults = legacyColors;
      Object.values(state.coverColorAssignments).forEach((assignments) => assignments.clear());
      const firstRaw = firstRecord["問題番号"];
      const imageDigits = String(firstRecord["問題画像"] || "").match(/^(\d+)/)?.[1] || "";
      const width = Math.max(firstRaw.length, imageDigits.length, 1);
      const firstNumber = orderedNumbers[0];
      elements.startNumber.value = String(firstNumber).padStart(width, "0");

      state.units = [];
      state.nextUnitId = 1;
      state.problemMeta.clear();
      elements.bookName.value = firstRecord["教材名"] || "";
      elements.gradeName.value = gradeSummary(records.map((record) => record["学年"]));
      elements.chapterName.value = firstRecord["章"] || "";
      elements.coverTopLine.value = elements.bookName.value.trim();
      elements.coverMainTitle.value = `${elements.chapterName.value.trim()}　解き直しノート`.trim();
      elements.coverMessage.textContent = "";

      let previousUnit = null;
      let matched = 0;
      const missing = [];
      for (let index = 0; index < items.length; index += 1) {
        const number = firstNumber + index;
        const record = byNumber.get(number);
        if (!record) {
          missing.push(String(number).padStart(width, "0"));
          continue;
        }

        const unit = record["単元"] || "";
        if (index === 0 || unit !== previousUnit) {
          state.units.push(createUnit(String(number).padStart(width, "0"), unit, false));
          previousUnit = unit;
        }

        state.problemMeta.set(items[index].selectedIndex, {
          category: record["分類"] || "",
          grade: record["学年"] || "",
          title: record["タイトル"] || "",
          target: record["目標時間"] || "",
          allowed: record["許容時間"] || "",
          difficulty: record["難易度"] || "",
          colorNumber: /^[1-5]$/.test(record["色番号"] || "") ? record["色番号"] : "",
          hint: record["ヒント"] || "",
          sourceName: record["元画像"] || "",
        });
        matched += 1;
      }

      const importedAssignments = coverAssignmentMap();
      for (const record of records) {
        const importedColor = record["表紙色"];
        if (/^#[0-9a-f]{6}$/i.test(importedColor || "")) {
          importedAssignments.set(coverValueFromRecord(record), normalizeHex(importedColor));
        }
      }
      state.problemCsvLoaded = true;

      if (state.units.length === 0) state.units.push(createUnit(elements.startNumber.value, "", false));
      const expectedLast = firstNumber + items.length - 1;
      const extra = orderedNumbers.filter((number) => number < firstNumber || number > expectedLast);
      render();

      elements.csvImportMessage.classList.toggle("error", missing.length > 0 || extra.length > 0);
      const gradeStarts = [];
      let lastGrade = null;
      for (const number of orderedNumbers) {
        const grade = byNumber.get(number)["学年"] || "未設定";
        if (grade !== lastGrade) {
          gradeStarts.push(`${String(number).padStart(width, "0")}から${grade}`);
          lastGrade = grade;
        }
      }
      if (missing.length === 0 && extra.length === 0 && records.length === items.length) {
        const restored = [];
        if ("学年" in firstRecord) restored.push(`学年：${gradeStarts.join("、")}`);
        if (firstRecord["表紙色分け"]) restored.push("表紙の色設定");
        if (firstRecord["ノート掲載項目"] !== undefined) restored.push("ノートの掲載項目");
        elements.csvImportMessage.textContent = `${matched}問の問題情報を読み込みました。${restored.length ? `${restored.join("、")}も反映しました。` : ""}`;
      } else {
        const notes = [];
        if (missing.length) notes.push(`画像側に対応する情報なし：${missing.join("、")}`);
        if (extra.length) notes.push(`選択画像の範囲外：${extra.map((n) => String(n).padStart(width, "0")).join("、")}`);
        if (records.length !== items.length) notes.push(`CSV ${records.length}問／画像 ${items.length}枚`);
        elements.csvImportMessage.textContent = `${matched}問を読み込みました。${notes.join("　")}`;
      }
      scheduleAutosave(0);
    } catch (error) {
      console.error(error);
      elements.csvImportMessage.classList.add("error");
      elements.csvImportMessage.textContent = `読み込めませんでした：${error.message}`;
    } finally {
      elements.csvInput.value = "";
    }
  }

  elements.projectSaveButton.addEventListener("click", exportProjectFile);
  elements.projectOpenButton.addEventListener("click", () => elements.projectFileInput.click());
  elements.projectFileInput.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (file) importProjectFile(file);
  });
  elements.resumeDialog.addEventListener("cancel", (event) => event.preventDefault());
  elements.resumeButton.addEventListener("click", async () => {
    if (!pendingStoredProject) return;
    elements.resumeButton.disabled = true;
    elements.startNewButton.disabled = true;
    try {
      applyProjectSnapshot(pendingStoredProject.project, pendingStoredProject.images);
      const savedAt = pendingStoredProject.project.savedAt;
      pendingStoredProject = null;
      autosaveSuspended = false;
      closeResumeDialog();
      setAutosaveStatus(`続きから再開・保存 ${savedAtLabel(savedAt)}`);
      requestPersistentStorage();
      scheduleAutosave(0);
    } catch (error) {
      console.error(error);
      setAutosaveStatus(`前回の作業を開けません：${error.message}`, "error");
    } finally {
      elements.resumeButton.disabled = false;
      elements.startNewButton.disabled = false;
    }
  });
  elements.startNewButton.addEventListener("click", async () => {
    elements.resumeButton.disabled = true;
    elements.startNewButton.disabled = true;
    try {
      await clearStoredProject();
    } catch (error) {
      console.error(error);
      setAutosaveStatus("前回の保存を消去できませんでした", "error");
    } finally {
      pendingStoredProject = null;
      autosaveSuspended = !autosaveAvailable;
      closeResumeDialog();
      elements.resumeButton.disabled = false;
      elements.startNewButton.disabled = false;
    }
  });

  elements.folderInput.addEventListener("change", (event) => addFiles(event.target.files));
  elements.filesInput.addEventListener("change", (event) => addFiles(event.target.files));
  elements.previewList.addEventListener("click", (event) => {
    const button = event.target.closest(".preview-image-button");
    if (button) openImagePreview(button);
  });
  elements.imagePreviewClose.addEventListener("click", closeImagePreview);
  elements.imagePreviewDialog.addEventListener("click", (event) => {
    if (event.target === elements.imagePreviewDialog) closeImagePreview();
  });
  elements.imagePreviewDialog.addEventListener("close", () => {
    elements.imagePreviewImage.removeAttribute("src");
    elements.imagePreviewImage.alt = "";
  });
  elements.startNumber.addEventListener("input", render);
  elements.sortOrder.addEventListener("change", render);
  elements.clearButton.addEventListener("click", () => {
    if (!window.confirm("選択した画像と端末内の自動保存を削除し、新しく始めますか？")) return;
    state.items = [];
    state.nextSelectedIndex = 0;
    state.units = [];
    state.nextUnitId = 1;
    state.problemMeta.clear();
    state.notebookImageCache.clear();
    state.problemCsvLoaded = false;
    state.coverColorDefaults = [...defaultCoverColors];
    Object.values(state.coverColorAssignments).forEach((assignments) => assignments.clear());
    elements.bookName.value = "";
    elements.gradeName.value = "";
    elements.chapterName.value = "";
    elements.selectionMessage.textContent = "選択を取り消しました。";
    elements.resultMessage.textContent = "";
    elements.csvImportMessage.textContent = "";
    elements.csvImportMessage.classList.remove("error");
    elements.csvInput.value = "";
    elements.csvMessage.textContent = "";
    elements.coverTopLine.value = "";
    elements.coverMainTitle.value = "";
    elements.coverName.value = "";
    elements.coverRules.value = "";
    elements.coverFooterMode.value = "auto";
    elements.notebookIncludeCover.checked = true;
    elements.coverMessage.textContent = "";
    elements.notebookMessage.textContent = "";
    elements.notebookProgressWrap.hidden = true;
    elements.progressWrap.hidden = true;
    render();
    clearStoredProject().catch(() => {});
  });
  elements.exportButton.addEventListener("click", exportZip);
  elements.csvButton.addEventListener("click", exportCsv);
  elements.notebookFieldOptions.addEventListener("change", () => {
    if (!state.problemCsvLoaded && selectedNotebookFields().size === 0) elements.coverColorMode.value = "none";
    renderNotebookInfoPreview();
    renderNotebookBuilder();
    renderCoverColorControls();
    renderCoverBuilder();
    elements.csvMessage.textContent = "";
  });
  elements.coverColorMode.addEventListener("change", () => {
    renderProblemInfo();
    elements.csvMessage.textContent = "";
  });
  elements.coverColorAssignments.addEventListener("input", (event) => {
    const input = event.target.closest("[data-cover-assignment]");
    if (!input) return;
    const color = normalizeHex(input.value);
    coverAssignmentMap().set(input.dataset.coverAssignment, color);
    const output = input.parentElement.querySelector("output");
    if (output) output.textContent = color;
    updateCoverColorViews();
  });
  elements.coverColorAssignments.addEventListener("change", (event) => {
    if (!event.target.closest("[data-cover-assignment]")) return;
    renderProblemInfo();
    elements.csvMessage.textContent = "";
  });
  elements.csvInput.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (file) importProblemCsv(file);
  });
  elements.coverPreviewButton.addEventListener("click", openCoverPreview);
  elements.coverDownloadButton.addEventListener("click", downloadCoverHtml);
  elements.notebookPreviewButton.addEventListener("click", () => generateNotebook("preview"));
  elements.notebookDownloadButton.addEventListener("click", () => generateNotebook("download"));
  elements.notebookIncludeCover.addEventListener("change", renderNotebookBuilder);
  elements.coverFooterMode.addEventListener("change", renderCoverBuilder);
  elements.gradeName.addEventListener("change", renderProblemInfo);
  elements.bookName.addEventListener("change", () => {
    elements.coverTopLine.value = elements.bookName.value.trim();
    renderCoverBuilder();
  });
  elements.chapterName.addEventListener("change", () => {
    elements.coverMainTitle.value = `${elements.chapterName.value.trim()}　解き直しノート`.trim();
    renderCoverBuilder();
  });
  elements.addUnitButton.addEventListener("click", () => {
    const number = startNumberInfo();
    const items = sortedItems();
    if (!number.valid || items.length === 0 || state.units.length >= items.length) return;
    const first = Number(number.raw);
    const last = first + items.length - 1;
    const existingStarts = state.units
      .map((unit) => Number(unit.start))
      .filter((value) => Number.isSafeInteger(value));
    const candidate = Math.min(last, Math.max(first, ...existingStarts) + 1);
    state.units.push(createUnit(String(candidate).padStart(number.raw.length, "0")));
    elements.csvMessage.textContent = "";
    renderProblemInfo();
    const rows = elements.unitList.querySelectorAll(".unit-row");
    const newest = rows[rows.length - 1];
    if (newest) newest.querySelector('[data-field="start"]').focus();
    scheduleAutosave();
  });

  elements.unitList.addEventListener("input", (event) => {
    const input = event.target.closest("input[data-field]");
    if (!input) return;
    const row = input.closest(".unit-row");
    const unit = state.units.find((candidate) => candidate.id === Number(row.dataset.unitId));
    if (!unit) return;
    unit[input.dataset.field] = input.value;
    if (input.dataset.field === "start") unit.auto = false;
    elements.csvMessage.textContent = "";
  });
  elements.unitList.addEventListener("change", (event) => {
    if (event.target.matches("input[data-field]")) renderProblemInfo();
  });
  elements.unitList.addEventListener("click", (event) => {
    const button = event.target.closest(".remove-unit");
    if (!button || button.disabled) return;
    const row = button.closest(".unit-row");
    state.units = state.units.filter((unit) => unit.id !== Number(row.dataset.unitId));
    elements.csvMessage.textContent = "";
    renderProblemInfo();
    scheduleAutosave();
  });

  elements.problemTableBody.addEventListener("input", (event) => {
    const control = event.target.closest("[data-meta-field]");
    if (!control) return;
    const row = control.closest("tr[data-item-id]");
    const itemId = Number(row.dataset.itemId);
    const item = state.items.find((candidate) => candidate.selectedIndex === itemId);
    if (!item) return;
    metaFor(item)[control.dataset.metaField] = control.value;
    elements.csvMessage.textContent = "";
  });
  elements.problemTableBody.addEventListener("change", (event) => {
    const control = event.target.closest("[data-meta-field]");
    if (!control) return;
    const row = control.closest("tr[data-item-id]");
    const item = state.items.find((candidate) => candidate.selectedIndex === Number(row.dataset.itemId));
    if (item) {
      metaFor(item)[control.dataset.metaField] = control.value;
      if (["grade", "category", "difficulty", "colorNumber"].includes(control.dataset.metaField)) renderProblemInfo();
    }
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      if (!state.busy) elements.dropZone.classList.add("is-dragging");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropZone.classList.remove("is-dragging");
    });
  });
  elements.dropZone.addEventListener("drop", (event) => addFiles(event.dataTransfer.files));
  elements.dropZone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      elements.filesInput.click();
    }
  });
  document.addEventListener("input", (event) => {
    if (!event.target.matches('input[type="file"]')) scheduleAutosave();
  });
  document.addEventListener("change", (event) => {
    if (!event.target.matches('input[type="file"]')) scheduleAutosave();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && !autosaveSuspended && state.items.length > 0) {
      window.clearTimeout(autosaveTimer);
      enqueuePersistence(saveCurrentProjectMetadata).catch(() => {});
    }
  });
  window.addEventListener("beforeunload", cleanObjectUrls);
  window.addEventListener("hashchange", () => {
    showWorkflowStep({ announce: true });
    scheduleAutosave();
  });
  window.addEventListener("resize", updateStickyLayout);

  if ("ResizeObserver" in window) {
    headerResizeObserver = new ResizeObserver(updateStickyLayout);
    headerResizeObserver.observe(elements.siteHeader);
  }

  updateStickyLayout();
  showWorkflowStep();
  renderCoverColorControls();
  renderNotebookInfoPreview();
  render();
  initializePersistence();
})();
