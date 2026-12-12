document.addEventListener("DOMContentLoaded", () => {
    let appCurriculumRegistry = [];
    let stateActiveLesson = null;
    let currentModuleScope = null;
    let speechUtterance = null;
    let isReadingAloud = false;

    // Primary View Panels Canvas Layer Roots
    const canvasMarketing = document.getElementById("marketing-canvas");
    const canvasDashboard = document.getElementById("dashboard-canvas");
    const canvasTextbook = document.getElementById("textbook-canvas");

    // Dynamic Lists & Target Content Slots Containers
    const gridMarketingPreview = document.getElementById("marketing-preview-grid");
    const gridAuthDashboardModules = document.getElementById("authenticated-modules-grid");
    const treeFilteredLessonsSpine = document.getElementById("sidebar-filtered-lessons-tree");
    const lblSidebarActiveModuleTitle = document.getElementById("sidebar-active-module-title");
    const blockLessonRenderPayload = document.getElementById("active-lesson-payload");
    const bannerContinueLearning = document.getElementById("continue-learning-banner");

    // Navigation & Mobile Drawer Node Target Selectors
    const appSidebarSpine = document.getElementById("application-sidebar-spine");
    const mobileSidebarOverlay = document.getElementById("sidebar-mobile-overlay");
    const mobileMenuTriggerBtn = document.getElementById("mobile-sidebar-toggle");

    // Nav Bar Button Interactive Action Anchors
    const brandLogoBtn = document.getElementById("brand-logo-btn");
    const btnNavDashboardBack = document.getElementById("nav-dashboard-back-btn");
    const btnNavAuthTrigger = document.getElementById("nav-auth-trigger");
    const btnNavSignoutTrigger = document.getElementById("nav-signout-trigger");
    const btnNavProfileTrigger = document.getElementById("nav-profile-trigger");
    const profileModal = document.getElementById("profile-modal-overlay");
    const overlayAuthModalBackdrop = document.getElementById("auth-modal-overlay");
    const btnSidebarReturnHub = document.getElementById("sidebar-return-hub-btn");

    // Global Header Search DOM References
    const searchWrapper = document.getElementById("header-search-wrapper");
    const searchInput = document.getElementById("global-lesson-search-input");
    const searchDropdown = document.getElementById("global-search-dropdown");

    let lessonSearchIndex = [];
    let currentUser = null;
    // Preserve a requested lesson while an anonymous visitor signs in.
    let pendingLessonId = null;

    async function apiRequest(endpoint, options = {}) {
        const response = await fetch(endpoint, {
            credentials: "same-origin",
            ...options,
            headers: {
                ...(options.headers || {}),
                ...(options.body ? { "Content-Type": "application/json" } : {})
            }
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Something went wrong. Please try again.");
        }

        return data;
    }

    function showAuthError(elementId, message) {
        const element = document.getElementById(elementId);
        element.textContent = message;
        element.classList.remove("hidden");
        element.classList.add("kl-feedback", "kl-feedback--error");
    }

    function clearAuthError(elementId) {
        const element = document.getElementById(elementId);
        element.textContent = "";
        element.classList.add("hidden");
    }

    // ============================================
    // STUDENT LEARNING PROGRESS
    // ============================================

    let studentProgress = null;

    async function refreshStudentProgress() {
        try {
            studentProgress = await apiRequest("/api/progress");
        } catch (error) {
            studentProgress = null;
            console.warn("Unable to load saved learning progress:", error);
        }

        return studentProgress;
    }

    function findLessonById(lessonId) {
        if (!lessonId) return null;

        for (const module of appCurriculumRegistry) {
            const lesson = module.lessons.find(item => item.id === lessonId);

            if (lesson) {
                return { module, lesson };
            }
        }

        return null;
    }

    function getLessonProgress(lessonId) {
        return studentProgress?.lessons?.find(
            item => item.lesson_id === lessonId
        ) || null;
    }

    function getOrderedLessons() {
        return appCurriculumRegistry.flatMap(module =>
            (module.lessons || []).map(lesson => ({ module, lesson }))
        );
    }

    function isEntireJourneyComplete() {
        const lessons = getOrderedLessons();
        return lessons.length > 0 && lessons.every(({ lesson }) =>
            getLessonProgress(lesson.id)?.status === "completed"
        );
    }

    function renderLearnerStartGuide() {
        const guide = document.getElementById("learner-start-guide");
        if (!guide) return;
        const hasStarted = (studentProgress?.lessons || []).length > 0 || (studentProgress?.quizAttempts || []).length > 0;
        guide.classList.toggle("hidden", hasStarted);
    }

    function renderLearnerRevisionSuggestions() {
        const section = document.getElementById("learner-revision-section");
        const host = document.getElementById("learner-revision-list");
        if (!section || !host) return;

        const attempts = Array.isArray(studentProgress?.quizAttempts) ? studentProgress.quizAttempts : [];
        const latestByQuestion = new Map();
        attempts.forEach(attempt => {
            const key = `${attempt.lesson_id}:${attempt.question_id}`;
            const stamp = Date.parse(attempt.attempted_at || "") || 0;
            const previous = latestByQuestion.get(key);
            if (!previous || stamp >= previous.stamp) latestByQuestion.set(key, { attempt, stamp });
        });

        const weakLessons = new Map();
        latestByQuestion.forEach(({ attempt }) => {
            if (attempt.is_correct === true || Number(attempt.is_correct) === 1) return;
            const entry = weakLessons.get(attempt.lesson_id) || { wrong: 0, latest: 0 };
            entry.wrong += 1;
            entry.latest = Math.max(entry.latest, Date.parse(attempt.attempted_at || "") || 0);
            weakLessons.set(attempt.lesson_id, entry);
        });

        const suggestions = [...weakLessons.entries()]
            .map(([lessonId, stats]) => ({ lessonId, stats, found: findLessonById(lessonId) }))
            .filter(item => item.found)
            .sort((a, b) => b.stats.latest - a.stats.latest || b.stats.wrong - a.stats.wrong)
            .slice(0, 3);

        if (!suggestions.length) {
            section.classList.add("hidden");
            host.innerHTML = "";
            return;
        }

        host.innerHTML = suggestions.map((item, index) => `
            <article class="learner-revision-card">
                <div><span class="learner-revision-label">SUGGESTED REVIEW</span><h3>${item.found.lesson.title}</h3><p>${item.stats.wrong} question${item.stats.wrong === 1 ? "" : "s"} may need another look.</p></div>
                <button class="brilliant-btn-secondary btn-sm" type="button" data-review-lesson="${item.lessonId}">Revisit lesson →</button>
            </article>`).join("");
        host.querySelectorAll("[data-review-lesson]").forEach(button => {
            button.addEventListener("click", () => {
                const found = findLessonById(button.dataset.reviewLesson);
                if (found) enterTextbookEnvironment(found.module, found.lesson.file, found.lesson.id);
            });
        });
        section.classList.remove("hidden");
    }

    // Resume an unfinished lesson; after a completed lesson, guide the learner
    // to the first unfinished lesson in curriculum order.
    function getNextLearningDestination() {
        const orderedLessons = getOrderedLessons();
        if (!orderedLessons.length) return null;

        const savedId = studentProgress?.lastAccessedLesson;
        const savedProgress = savedId ? getLessonProgress(savedId) : null;
        const savedDestination = savedId
            ? orderedLessons.find(item => item.lesson.id === savedId)
            : null;

        if (savedDestination && savedProgress?.status !== "completed") {
            return { ...savedDestination, state: "resume" };
        }

        const firstIncomplete = orderedLessons.find(item =>
            getLessonProgress(item.lesson.id)?.status !== "completed"
        );

        return firstIncomplete
            ? { ...firstIncomplete, state: savedDestination ? "next" : "start" }
            : { ...orderedLessons[orderedLessons.length - 1], state: "complete" };
    }

    async function saveLessonAccess(lessonId) {
        try {
            const result = await apiRequest("/api/progress/lesson", {
                method: "POST",
                body: JSON.stringify({
                    lessonId,
                    action: "access"
                })
            });

            if (!studentProgress) {
                studentProgress = {
                    ok: true,
                    lastAccessedLesson: lessonId,
                    lessons: [],
                    quizAttempts: []
                };
            }

            studentProgress.lastAccessedLesson = lessonId;

            const existing = studentProgress.lessons.find(
                item => item.lesson_id === lessonId
            );

            if (existing) {
                existing.status = result.status;
                existing.last_accessed_at = new Date().toISOString();
            } else {
                studentProgress.lessons.push({
                    lesson_id: lessonId,
                    status: result.status,
                    last_accessed_at: new Date().toISOString(),
                    completed_at: null
                });
            }

        } catch (error) {
            console.warn("Unable to save lesson access:", error);
        }
    }

    function applyThemePreference(theme) {
        const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        const shouldBeDark = theme === "dark" || (theme === "system" && prefersDark);
        document.documentElement.classList.toggle("dark", shouldBeDark);
        updateDarkModeUIState(shouldBeDark);
        if (theme === "system") localStorage.removeItem("theme");
        else localStorage.setItem("theme", theme);
    }

    async function saveThemePreference(theme) {
        if (!currentUser) return;
        try {
            const result = await apiRequest("/api/profile", {
                method: "POST",
                body: JSON.stringify({
                    name: currentUser.name,
                    theme,
                    language: currentUser.language || "en"
                })
            });
            currentUser = result.user;
        } catch (error) {
            console.warn("Unable to sync appearance preference:", error);
        }
    }

    function openProfileModal() {
        if (!currentUser || !profileModal) return;
        document.getElementById("profile-name").value = currentUser.name || "";
        document.getElementById("profile-email").value = currentUser.email || "";
        document.getElementById("profile-theme").value = currentUser.theme || "system";
        document.getElementById("profile-language").value = currentUser.language || "en";
        const feedback = document.getElementById("profile-feedback");
        feedback.textContent = "";
        feedback.className = "kl-feedback hidden";
        profileModal.classList.remove("hidden");
    }

    function closeProfileModal() {
        profileModal?.classList.add("hidden");
    }

    async function showAuthenticatedDashboard(user) {
        currentUser = user;

        closeAuthModal();

        canvasMarketing.classList.add("hidden");
        canvasTextbook.classList.add("hidden");
        canvasDashboard.classList.remove("hidden");
        document.body.classList.remove("learner-reading-mode");

        btnNavAuthTrigger.classList.add("hidden");
        btnNavSignoutTrigger.classList.remove("hidden");
        btnNavProfileTrigger.classList.remove("hidden");
        applyThemePreference(user.theme || "system");

        if (window.innerWidth >= 768) {
            searchWrapper.classList.remove("hidden");
        }

        await refreshStudentProgress();

        renderAuthenticatedHub(appCurriculumRegistry);
        initializeFeedbackPrompt();
    }

    function openPendingLesson() {
        if (!pendingLessonId) return false;

        const target = findLessonById(pendingLessonId);
        pendingLessonId = null;

        if (!target) return false;

        enterTextbookEnvironment(
            target.module,
            target.lesson.file,
            target.lesson.id
        );

        return true;
    }

    // Boot Application Pipeline Sequence
    async function initializeSystemLifecycle() {
        try {
            const registryStream = await fetch('data/curriculum.json');
            appCurriculumRegistry = await registryStream.json();

            // renderAnonymousPreviewGrid(appCurriculumRegistry);
            // //console.log("Curriculum Object", appCurriculumRegistry);
            // buildSearchIndex(appCurriculumRegistry);
            // setupGlobalEventListeners();
            // setupMobileDrawerLifecycle();

            renderAnonymousPreviewGrid(appCurriculumRegistry);

            buildSearchIndex(appCurriculumRegistry);

            setupGlobalEventListeners();

            setupMobileDrawerLifecycle();

            // --------------------------------------------------
            // Restore authenticated session
            // --------------------------------------------------

            const params = new URLSearchParams(window.location.search);
            pendingLessonId = params.get("lesson");
            const shouldOpenLogin = params.get("auth") === "login";
            if (shouldOpenLogin) {
                params.delete("auth");
                const cleanUrl = new URL(window.location.href);
                cleanUrl.searchParams.delete("auth");
                window.history.replaceState({}, "", cleanUrl);
                openAuthModal("login");
            }

            const sessionResponse = await fetch("/api/me", {
                credentials: "same-origin"
            });

            if (sessionResponse.ok) {

                const sessionData = await sessionResponse.json();

                if (sessionData.authenticated && sessionData.user) {

                    await showAuthenticatedDashboard(sessionData.user);

                    // Restore the requested lesson after the authenticated view is ready.
                    openPendingLesson();

                }

            } else if (pendingLessonId) {

                // Keep the lesson ID in memory, but remove it from the public URL
                // while the visitor signs in. It will be restored after login.
                const url = new URL(window.location);
                url.searchParams.delete("lesson");
                window.history.replaceState({}, "", url);

                openAuthModal("login");
            }

        } catch (error) {
            console.error("Critical error mapping platform layout configurations streams:", error);
        }
    }

    // Public Anonymous Dashboard View Map
    // function renderAnonymousPreviewGrid(modules) {
    //     gridMarketingPreview.innerHTML = "";
    //     const styles = ['mod-blue', 'mod-green', 'mod-orange', 'mod-red', 'mod-yellow'];

    //     modules.forEach((mod, idx) => {
    //         const card = document.createElement("div");
    //         card.className = `brilliant-card ${styles[idx % styles.length]}`;
    //         card.innerHTML = `
    //             <div>
    //                 <h3>${mod.moduleName}</h3>
    //                 <p>${mod.description}</p>
    //             </div>
    //             <div class="card-meta-row">
    //                 <span class="chapter-badge">${mod.lessons.length} Chapters</span>
    //             </div>
    //         `;
    //         card.addEventListener("click", () => openAuthModal('register'));
    //         gridMarketingPreview.appendChild(card);
    //     });
    // }
    function renderAnonymousPreviewGrid(modules) {
        gridMarketingPreview.innerHTML = "";

        const styles = [
            'mod-blue',
            'mod-green',
            'mod-orange',
            'mod-red',
            'mod-yellow'
        ];

        modules.forEach((mod, idx) => {
            const card = document.createElement("div");

            card.className = `brilliant-card ${styles[idx % styles.length]}`;

            const moduleNumber = String(idx + 1).padStart(2, "0");

            card.innerHTML = `
            <div class="module-card-content">

                <div class="module-card-topline">
                    <span class="module-number">
                        MODULE ${moduleNumber}
                    </span>
                </div>

                <h3>${mod.moduleName}</h3>

                <p>${mod.description}</p>

            </div>

            <div class="card-meta-row">
                <span class="chapter-badge">
                    ${mod.lessons.length} Chapters
                </span>

                <span class="module-card-arrow" aria-hidden="true">
                    →
                </span>
            </div>
        `;

            card.addEventListener("click", () => openAuthModal('register'));

            gridMarketingPreview.appendChild(card);
        });
    }

    // Learner dashboard metrics are derived from the curriculum and saved server progress.
    function renderLearnerProgressOverview(modules) {
        const host = document.getElementById("learner-progress-overview");
        if (!host) return;

        const allModules = Array.isArray(modules) ? modules : [];
        const allLessons = allModules.flatMap(module => Array.isArray(module.lessons) ? module.lessons : []);
        const lessonRecords = Array.isArray(studentProgress?.lessons) ? studentProgress.lessons : [];
        const quizAttempts = Array.isArray(studentProgress?.quizAttempts) ? studentProgress.quizAttempts : [];
        const completedIds = new Set(lessonRecords
            .filter(record => record?.status === "completed")
            .map(record => record.lesson_id));
        const completedCount = allLessons.filter(lesson => completedIds.has(lesson.id)).length;
        const totalLessons = allLessons.length;
        const attemptCount = quizAttempts.length;
        const correctCount = quizAttempts.filter(attempt => attempt?.is_correct === true || Number(attempt?.is_correct) === 1).length;
        const accuracy = attemptCount ? Math.round((correctCount / attemptCount) * 100) : null;
        const courseProgress = totalLessons ? Math.round((completedCount / totalLessons) * 100) : 0;
        const number = value => new Intl.NumberFormat().format(value);

        host.innerHTML = `
            <article class="learner-stat-card">
                <span class="learner-stat-label">Lessons completed</span>
                <strong class="learner-stat-value">${number(completedCount)}<small> / ${number(totalLessons)}</small></strong>
                <span class="learner-stat-note">Completed lessons</span>
            </article>
            <article class="learner-stat-card">
                <span class="learner-stat-label">Quiz questions attempted</span>
                <strong class="learner-stat-value">${number(attemptCount)}</strong>
                <span class="learner-stat-note">Including repeat attempts</span>
            </article>
            <article class="learner-stat-card">
                <span class="learner-stat-label">Quiz accuracy</span>
                <strong class="learner-stat-value">${accuracy === null ? "—" : accuracy + "%"}</strong>
                <span class="learner-stat-note">${number(correctCount)} correct ${attemptCount ? "out of " + number(attemptCount) : "· no attempts yet"}</span>
            </article>
            <article class="learner-stat-card learner-stat-card-progress">
                <span class="learner-stat-label">Course progress</span>
                <strong class="learner-stat-value">${totalLessons ? courseProgress + "%" : "—"}</strong>
                <span class="learner-stat-note">${number(completedCount)} of ${number(totalLessons)} lessons completed</span>
                <div class="learner-progress-track" role="progressbar" aria-label="Overall course progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${courseProgress}"><span class="learner-progress-fill" style="width:${courseProgress}%"></span></div>
            </article>`;
    }

    // Authenticated Student Module Grid Selection Hub Screen
    function renderAuthenticatedHub(modules) {
        gridAuthDashboardModules.innerHTML = "";
        const styles = ['mod-blue', 'mod-green', 'mod-orange', 'mod-red', 'mod-yellow'];
        const lessonRecords = Array.isArray(studentProgress?.lessons) ? studentProgress.lessons : [];
        const completedIds = new Set(lessonRecords.filter(record => record?.status === "completed").map(record => record.lesson_id));

        renderLearnerProgressOverview(modules);
        renderLearnerStartGuide();
        renderLearnerRevisionSuggestions();

        modules.forEach((mod, idx) => {
            const lessons = Array.isArray(mod.lessons) ? mod.lessons : [];
            const completed = lessons.filter(lesson => completedIds.has(lesson.id)).length;
            const total = lessons.length;
            const percent = total ? Math.round(completed * 100 / total) : 0;
            const nextLesson = lessons.find(lesson => getLessonProgress(lesson.id)?.status !== "completed");
            const card = document.createElement("div");
            card.className = `brilliant-card ${styles[idx % styles.length]} learner-module-card`;
            card.innerHTML = `
                <div>
                    <h3>${mod.moduleName}</h3>
                    <p>${mod.description}</p>
                </div>
                <div class="learner-module-progress">
                    <div class="learner-module-progress-meta"><span>${completed} of ${total} lessons completed</span><strong>${percent}%</strong></div>
                    <div class="learner-progress-track" role="progressbar" aria-label="${mod.moduleName} progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span class="learner-progress-fill" style="width:${percent}%"></span></div>
                </div>
                <div class="learner-module-next">
                    ${nextLesson
                        ? `<span class="learner-module-next-label">UP NEXT</span><strong>${nextLesson.title}</strong>`
                        : `<span class="learner-module-complete">✓ All lessons completed</span>`}
                </div>
                <div class="card-meta-row">
                    <span class="chapter-badge">${total} Lessons →</span>
                </div>
            `;
            card.addEventListener("click", () => enterTextbookEnvironment(mod));
            gridAuthDashboardModules.appendChild(card);
        });

        evaluateSavePointStateToken();
    }

    // Process and Inject context into "Continue Where You Left Off" banner
    // ============================================
    // CONTINUE LEARNING - SERVER-SIDE PROGRESS
    // ============================================

    function evaluateSavePointStateToken() {
        const destination = getNextLearningDestination();

        if (!destination) {
            bannerContinueLearning.classList.add("hidden");
            bannerContinueLearning.innerHTML = "";
            return;
        }

        if (destination.state === "complete") {
            bannerContinueLearning.innerHTML = `
                <div class="resume-text-left">
                    <p>JOURNEY COMPLETED</p>
                    <h3>You've completed all 100 lessons.</h3>
                    <span class="resume-next-hint">You can revisit any lesson from the curriculum.</span>
                <button class="brilliant-btn-primary btn-sm" id="action-view-certificate-btn">View certificate</button>
                </div>`;
            bannerContinueLearning.classList.remove("hidden");
            document.getElementById("action-view-certificate-btn")?.addEventListener("click", () => window.triggerCompletionCertificate?.());
            return;
        }

        const statusLabel = destination.state === "resume"
            ? "CONTINUE WHERE YOU LEFT OFF"
            : destination.state === "next" ? "YOUR NEXT LESSON" : "START LEARNING";
        const actionLabel = destination.state === "resume" ? "Continue learning →" : "Start next lesson →";

        bannerContinueLearning.innerHTML = `
            <div class="resume-text-left">
                <p>${statusLabel}</p>
                <h3>${destination.lesson.title}</h3>
                <span class="resume-next-hint">${destination.module.moduleName}</span>
            </div>
            <button class="brilliant-btn-primary btn-sm" id="action-trigger-resume-btn">${actionLabel}</button>
        `;

        bannerContinueLearning.classList.remove("hidden");
        document.getElementById("action-trigger-resume-btn")?.addEventListener("click", () => {
            enterTextbookEnvironment(destination.module, destination.lesson.file, destination.lesson.id);
        });
    }

    // Responsive Mobile Overlay Control Hooks
    function setupMobileDrawerLifecycle() {
        const closeDrawerAction = () => {
            appSidebarSpine.classList.remove("drawer-open");
            mobileSidebarOverlay.classList.add("hidden");
            mobileMenuTriggerBtn.setAttribute("aria-expanded", "false");
            mobileMenuTriggerBtn.setAttribute("aria-label", "Open lesson navigation");
        };

        mobileMenuTriggerBtn.setAttribute("aria-label", "Open lesson navigation");
        mobileMenuTriggerBtn.setAttribute("aria-controls", "application-sidebar-spine");
        mobileMenuTriggerBtn.setAttribute("aria-expanded", "false");

        const syncDrawerState = () => {
            const isOpen = appSidebarSpine.classList.contains("drawer-open");
            mobileSidebarOverlay.classList.toggle("hidden", !isOpen);
            mobileMenuTriggerBtn.setAttribute("aria-expanded", String(isOpen));
            mobileMenuTriggerBtn.setAttribute("aria-label", isOpen ? "Close lesson navigation" : "Open lesson navigation");
        };

        mobileMenuTriggerBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            appSidebarSpine.classList.toggle("drawer-open");
            syncDrawerState();
        });

        mobileSidebarOverlay.addEventListener("click", closeDrawerAction);
        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && appSidebarSpine.classList.contains("drawer-open")) {
                closeDrawerAction();
                syncDrawerState();
                mobileMenuTriggerBtn.focus();
            }
        });
    }

    // Initialize Textbook Module View Scope Viewport Framework
    function enterTextbookEnvironment(moduleObject, optCustomFile = null, optCustomId = null) {
        currentModuleScope = moduleObject;
        lblSidebarActiveModuleTitle.textContent = moduleObject.moduleName;
        treeFilteredLessonsSpine.innerHTML = "";

        moduleObject.lessons.forEach(lesson => {
            const li = document.createElement("li");
            const progress = getLessonProgress(lesson.id);
            const isCompleted = progress?.status === "completed";
            const isInProgress = !isCompleted && Boolean(progress);
            li.className = `sidebar-lessons-li${isCompleted ? " lesson-is-complete" : isInProgress ? " lesson-is-in-progress" : " lesson-not-started"}`;
            li.dataset.lessonKeyId = lesson.id;
            const title = document.createElement("span");
            title.className = "sidebar-lesson-title";
            title.textContent = lesson.title;
            const state = document.createElement("span");
            state.className = "sidebar-lesson-state";
            state.textContent = isCompleted ? "✓" : isInProgress ? "In progress" : "";
            state.setAttribute("aria-label", isCompleted ? "Completed" : isInProgress ? "In progress" : "Not started");
            li.append(title, state);
            li.addEventListener("click", () => {
                speechSynthesis.cancel();
                isReadingAloud = false;
                fetchAndParseTextbookSheet(lesson.file, lesson.id);
                // Explicitly auto-shut off panel drawer upon selection on mobile screens
                appSidebarSpine.classList.remove("drawer-open");
                mobileSidebarOverlay.classList.add("hidden");
                mobileMenuTriggerBtn.setAttribute("aria-expanded", "false");
                mobileMenuTriggerBtn.setAttribute("aria-label", "Open lesson navigation");
            });
            treeFilteredLessonsSpine.appendChild(li);
        });

        canvasDashboard.classList.add("hidden");
        canvasTextbook.classList.remove("hidden");
        document.body.classList.add("learner-reading-mode");
        btnNavDashboardBack.classList.remove("hidden");
        mobileMenuTriggerBtn.classList.remove("hidden"); // Reveal hamburger icon in reading view

        if (optCustomFile && optCustomId) {
            fetchAndParseTextbookSheet(optCustomFile, optCustomId);
        } else if (moduleObject.lessons.length > 0) {
            const nextLesson = moduleObject.lessons.find(lesson =>
                getLessonProgress(lesson.id)?.status !== "completed"
            ) || moduleObject.lessons[moduleObject.lessons.length - 1];
            fetchAndParseTextbookSheet(nextLesson.file, nextLesson.id);
        }
    }

    // Pull Dynamic Page Nodes Elements Payload Structure JSON
    async function fetchAndParseTextbookSheet(filePath, assetId) {
        try {
            const stream = await fetch(filePath);
            stateActiveLesson = await stream.json();

            // Track meaningful learning activity after the lesson content loads.
            window.KiteLearnAnalytics?.track("lesson_start", { lesson_id: assetId });

            // Record the first lesson only after analytics consent. If the learner
            // grants consent while this lesson is still open, record it then.
            const trackFirstLessonStarted = () => {
                if (localStorage.getItem("kl_first_lesson_started")) return;
                if (!window.KiteLearnAnalytics?.getAnalyticsConsent()) return;

                window.KiteLearnAnalytics.track("first_lesson_started", { lesson_id: assetId });
                localStorage.setItem("kl_first_lesson_started", "1");
                document.removeEventListener(
                    "kitelearn:analytics-consent-granted",
                    trackFirstLessonStarted
                );
            };

            if (!localStorage.getItem("kl_first_lesson_started")) {
                if (window.KiteLearnAnalytics?.getAnalyticsConsent()) {
                    trackFirstLessonStarted();
                } else {
                    document.addEventListener(
                        "kitelearn:analytics-consent-granted",
                        trackFirstLessonStarted
                    );
                }
            }

            // Save the student's last accessed lesson
            await saveLessonAccess(assetId);
            const activeSidebarItem = document.querySelector(`[data-lesson-key-id="${assetId}"]`);
            if (activeSidebarItem && getLessonProgress(assetId)?.status !== "completed") {
                activeSidebarItem.classList.remove("lesson-not-started");
                activeSidebarItem.classList.add("lesson-is-in-progress");
                const stateLabel = activeSidebarItem.querySelector(".sidebar-lesson-state");
                if (stateLabel) stateLabel.textContent = "In progress";
            }

            // Update browser URL
            const url = new URL(window.location);
            url.searchParams.set("lesson", assetId);
            window.history.pushState({}, "", url);
            document.title = `${stateActiveLesson.title} | KiteLearn`;

            localStorage.setItem("academy_bookmark_file", filePath);
            localStorage.setItem("academy_bookmark_id", assetId);
            localStorage.setItem("academy_bookmark_title", stateActiveLesson.title);

            document.querySelectorAll(".sidebar-lessons-li").forEach(n => n.classList.remove("node-active"));
            const currentMatchElement = document.querySelector(`[data-lesson-key-id="${assetId}"]`);
            if (currentMatchElement) currentMatchElement.classList.add("node-active");



            let markup = `
    <span class="lesson-super">${stateActiveLesson.module}</span>

    <h1 class="lesson-title-heading">
        ${stateActiveLesson.title}
    </h1>

    <div class="lesson-meta-bar">

        <span> ${stateActiveLesson.readingTime}</span>

        <span>•</span>

        <span> ${stateActiveLesson.difficulty}</span>

        <button
            id="lesson-read-aloud-btn"
            class="lesson-read-btn">

            🔊 Listen

        </button>

    </div>
`;

            let quizSectionOpen = false;

            stateActiveLesson.blocks.forEach((block, blockIndex) => {
                if (block.type === "quiz") {
                    if (!quizSectionOpen) {
                        markup += `<div class="reader-quiz-container">`;
                        quizSectionOpen = true;
                    }

                    const questionIndex = stateActiveLesson.blocks
                        .slice(0, blockIndex + 1)
                        .filter(item => item.type === "quiz").length - 1;

                    markup += `
                        <div class="quiz-question-block">
                            <div class="quiz-question-title">${block.question}</div>
                    `;

                    block.choices.forEach((choice, choiceIdx) => {
                        markup += `
                            <div
                                class="quiz-choice-row"
                                data-question-index="${questionIndex}"
                                data-answer-index="${choiceIdx}"
                                data-correct-answer-text="${String(block.choices[block.correctAnswer] ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}"
                                data-explanation="${String(block.explanation || "Review the related explanation in this lesson to reinforce the concept.").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}"
                                onclick="selectQuizChoice(${questionIndex}, ${choiceIdx}, ${block.correctAnswer}, this)"
                                role="radio"
                                aria-checked="false"
                                tabindex="0">
                                ${choice}
                            </div>
                        `;
                    });

                    markup += `
                            <div class="quiz-feedback" id="quiz-feedback-${questionIndex}" aria-live="polite"></div>
                        </div>
                    `;
                } else {
                    if (quizSectionOpen) {
                        markup += `</div>`;
                        quizSectionOpen = false;
                    }

                    if (block.type === "diagram") {
                        const escapeDiagramText = (value) => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[char]));
                        const txt = escapeDiagramText;
                        const node = (item, extra = "") => `<div class="reader-diagram-node ${extra}"><strong>${txt(item.title)}</strong>${item.description ? `<p>${txt(item.description)}</p>` : ""}</div>`;
                        let visual = "";
                        if (block.layout === "ecosystem") {
                            visual = `<div class="reader-ecosystem">${node(block.nodes?.[0], "ecosystem-investor")}<div class="reader-ecosystem-link">connects through</div>${node(block.nodes?.[1], "ecosystem-broker")}<div class="reader-ecosystem-exchange">${node(block.center, "ecosystem-center")}</div><div class="reader-ecosystem-support">${(block.nodes || []).slice(2).map(x => node(x)).join("")}</div></div>`;
                        } else if (block.layout === "timeline") {
                            visual = `<ol class="reader-timeline">${(block.milestones || []).map((x,i) => `<li><span class="reader-timeline-marker">${i+1}</span>${node(x)}</li>`).join("")}</ol>`;
                        } else if (block.layout === "branches") {
                            visual = `<div class="reader-branch-start">${node(block.start)}</div><div class="reader-branch-lines" aria-hidden="true">↓</div><div class="reader-branches">${(block.branches || []).map(x => `<div class="reader-branch"><span class="reader-branch-label">${txt(x.label)}</span>${node(x)}</div>`).join("")}</div><div class="reader-branch-merge" aria-hidden="true">↓</div><div class="reader-branch-finish">${node(block.finish)}</div>`;
                        } else if (block.layout === "decision") {
                            const decisionOptions = block.options || [];
                            visual = `<div class="reader-decision-start">${node(block.start)}</div><div class="reader-decision-question">${txt(block.question)}</div><div class="reader-decision-options">${decisionOptions.map((x, index) => `<div class="reader-decision-option"><span class="reader-branch-label">${txt(x.label)}</span>${node(x)}${index === 1 && (block.finish || []).length ? `<div class="reader-decision-continue" aria-hidden="true">↓</div><div class="reader-decision-finish">${(block.finish || []).map(item => node(item)).join("")}</div>` : ""}</div>`).join("")}</div>`;
                        } else if (block.layout === "comparison") {
                            visual = `<div class="reader-comparison">${(block.records || []).map((x,i) => `<div class="reader-comparison-card"><span class="reader-comparison-index">${i+1}</span><strong>${txt(x.title)}</strong><em>${txt(x.question)}</em><p>${txt(x.description)}</p></div>`).join("")}</div>`;
                        } else if (block.layout === "application-form") {
                            visual = `<div class="reader-application-form"><div class="reader-form-top"><span>ACCOUNT APPLICATION</span><strong>Illustrative form</strong></div><div class="reader-form-fields">${(block.fields || []).map((x,i) => `<div class="reader-form-field"><span>${i+1}</span><div><strong>${txt(x.title)}</strong><p>${txt(x.description)}</p></div></div>`).join("")}</div></div>`;
                        } else if (block.layout === "dashboard") {
                            visual = `<div class="reader-dashboard"><div class="reader-dashboard-top"><span class="reader-dashboard-dot"></span><span class="reader-dashboard-dot"></span><span class="reader-dashboard-dot"></span><strong>TRADING DASHBOARD</strong><small>Illustrative layout</small></div><div class="reader-dashboard-grid">${(block.sections || []).map(x => `<div class="reader-dashboard-tile"><strong>${txt(x.title)}</strong><p>${txt(x.description)}</p></div>`).join("")}</div></div>`;
                        } else if (block.layout === "search-results") {
                            visual = `<div class="reader-search-panel"><div class="reader-search-query"><span aria-hidden="true">⌕</span> Search for a company or symbol</div><div class="reader-search-results">${(block.results || []).map((x,i) => `<div class="reader-search-result"><span class="reader-search-result-number">${i+1}</span><div><strong>${txt(x.title)}</strong><p>${txt(x.description)}</p></div></div>`).join("")}</div></div>`;
                        } else if (block.layout === "order-ticket") {
                            visual = `<div class="reader-order-tickets">${(block.tickets || []).map((x,i) => `<div class="reader-order-ticket"><div class="reader-order-ticket-head"><span>${i===0?'A':'B'}</span><strong>${txt(x.title)}</strong></div><p>${txt(x.description)}</p><div class="reader-order-ticket-detail">${txt(x.detail)}</div><p class="reader-order-ticket-outcome">${txt(x.outcome)}</p></div>`).join("")}</div>`;
                        } else if (block.layout === "mode-comparison") {
                            visual = `<div class="reader-mode-comparison">${(block.modes || []).map((x,i) => `<div class="reader-mode-card"><span class="reader-mode-kicker">${i===0?'OWNERSHIP':'SAME-DAY TRADING'}</span><strong>${txt(x.title)}</strong><p>${txt(x.description)}</p><em>${txt(x.detail)}</em></div>`).join("")}</div>`;
                        } else if (block.layout === "visual-grid") {
                            visual = `<div class="reader-visual-grid">${(block.records || []).map(x => `<div class="reader-visual-card"><strong>${txt(x.title)}</strong><p>${txt(x.description)}</p></div>`).join("")}</div>`;
                        } else if (block.layout === "portfolio-overlap") {
                            const holdings = block.holdings || [];
                            visual = `<div class="reader-portfolio-overlap"><div class="reader-portfolio-label">${txt(block.portfolioLabel || "One portfolio")}</div><div class="reader-portfolio-holdings">${holdings.map((item,index) => `<div class="reader-portfolio-holding reader-portfolio-${txt(item.kind || "fund")}"><span class="reader-portfolio-kicker">${txt(item.title)}</span><strong>${txt(item.subtitle)}</strong><p>${txt(item.description)}</p></div>`).join("")}</div><div class="reader-portfolio-overlap-note"><strong>Shared underlying holding</strong><p>${txt(block.overlap || "Some investments may own the same underlying company.")}</p></div><div class="reader-portfolio-takeaway">${txt(block.takeaway || "Look through each investment to understand the portfolio's actual exposure.")}</div></div>`;
                        } else if (block.layout === "allocation") {
                            const allocationRecords = block.records || [];
                            const allocationTotal = allocationRecords.reduce((sum, item) => sum + Number(item.percentage || 0), 0);
                            visual = `<div class="reader-allocation"><div class="reader-allocation-total"><span>${txt(block.totalLabel || "Example portfolio")}</span><strong>${txt(block.totalValue || "")}</strong></div><div class="reader-allocation-bar" role="img" aria-label="Portfolio allocation: ${allocationRecords.map(x => `${txt(x.title)} ${Number(x.percentage)||0}%`).join(", ")}">${allocationRecords.map(x => `<span class="reader-allocation-segment reader-allocation-${txt(x.color || "blue")}" style="width:${Math.max(0,Math.min(100,Number(x.percentage)||0))}%"></span>`).join("")}</div><div class="reader-allocation-legend">${allocationRecords.map(x => `<div class="reader-allocation-item"><div class="reader-allocation-item-head"><span class="reader-allocation-swatch reader-allocation-${txt(x.color || "blue")}"></span><strong>${txt(x.title)}</strong><b>${Number(x.percentage)||0}%</b></div><div class="reader-allocation-amount">${txt(x.amount || "")}</div><p>${txt(x.description || "")}</p></div>`).join("")}</div>${allocationTotal !== 100 ? `<p class="reader-allocation-note">Illustrative proportions total ${allocationTotal}%.</p>` : ""}</div>`;
                        } else if (block.layout === "atr-explainer") {
                            visual = `
                                <div class="reader-atr-visual">
                                    <div class="reader-atr-intro">For each period, compare these three distances. <strong>The largest one is the True Range.</strong></div>
                                    <div class="reader-atr-formulas">
                                        <div class="reader-atr-formula"><span class="reader-atr-step">1</span><strong>Current High − Current Low</strong><b>₹110 − ₹104 = ₹6</b><small>The current period's full range</small></div>
                                        <div class="reader-atr-formula"><span class="reader-atr-step">2</span><strong>|Current High − Previous Close|</strong><b>|₹110 − ₹106| = ₹4</b><small>Checks the distance from the previous close to the high</small></div>
                                        <div class="reader-atr-formula"><span class="reader-atr-step">3</span><strong>|Current Low − Previous Close|</strong><b>|₹104 − ₹106| = ₹2</b><small>Checks the distance from the previous close to the low</small></div>
                                    </div>
                                    <div class="reader-atr-result"><span>True Range for this period</span><strong>₹6</strong><small>The largest of ₹6, ₹4 and ₹2</small></div>
                                    <div class="reader-atr-average">
                                        <div class="reader-atr-average-title">How True Range becomes a 14-period ATR</div>
                                        <div class="reader-atr-methods">
                                            <section class="reader-atr-method">
                                                <span class="reader-atr-method-label">STEP 1 · FIRST ATR</span>
                                                <strong>Calculate the initial average</strong>
                                                <div class="reader-atr-equation">Add the first 14 True Range values ÷ 14</div>
                                                <p>This gives the first 14-period ATR.</p>
                                            </section>
                                            <section class="reader-atr-method reader-atr-method-update">
                                                <span class="reader-atr-method-label">STEP 2 · EACH NEW PERIOD</span>
                                                <strong>Update it using Wilder's smoothing</strong>
                                                <div class="reader-atr-equation">(Previous ATR × 13 + Current True Range) ÷ 14</div>
                                                <p>Keep 13 parts of the previous ATR and add 1 part of the latest True Range.</p>
                                            </section>
                                        </div>
                                        <p class="reader-atr-period-note">A 14-period ATR uses 14 periods. On a daily chart, these are 14 trading days. Each new period adds its True Range and updates the ATR.</p>
                                    </div>
                                </div>`;
                        } else if (block.layout === "plot" && block.plotType === "Bollinger Bands") {
                            visual = `
                                <div class="reader-bollinger-visual">
                                    <svg class="reader-bollinger-svg" viewBox="0 0 800 350" role="img" aria-label="Illustrative Bollinger Bands chart. The upper and lower bands are close together during a narrow phase, spread apart as volatility increases, and move closer again as volatility decreases. A middle moving average runs between them, with price moving above and below it.">
                                        <defs>
                                            <clipPath id="bollingerChartClip"><rect x="66" y="62" width="690" height="220" rx="2"/></clipPath>
                                        </defs>
                                        <text x="66" y="27" class="reader-bollinger-axis-title">Price (illustrative)</text>
                                        <line x1="66" y1="62" x2="66" y2="282" class="reader-bollinger-axis"/>
                                        <line x1="66" y1="282" x2="756" y2="282" class="reader-bollinger-axis"/>
                                        <line x1="66" y1="117" x2="756" y2="117" class="reader-bollinger-grid"/>
                                        <line x1="66" y1="172" x2="756" y2="172" class="reader-bollinger-grid"/>
                                        <line x1="66" y1="227" x2="756" y2="227" class="reader-bollinger-grid"/>
                                        <g clip-path="url(#bollingerChartClip)">
                                            <path d="M66 142 L165 139 L264 130 L363 111 L462 82 L561 69 L660 93 L756 130 L756 224 L660 239 L561 231 L462 222 L363 205 L264 193 L165 188 L66 190 Z" class="reader-bollinger-fill"/>
                                            <path d="M66 142 L165 139 L264 130 L363 111 L462 82 L561 69 L660 93 L756 130" class="reader-bollinger-band"/>
                                            <path d="M66 190 L165 188 L264 193 L363 205 L462 222 L561 231 L660 239 L756 224" class="reader-bollinger-band"/>
                                            <path d="M66 166 L165 164 L264 162 L363 158 L462 152 L561 150 L660 166 L756 177" class="reader-bollinger-middle"/>
                                            <path d="M66 171 L115 157 L165 174 L214 166 L264 181 L313 145 L363 166 L412 137 L462 161 L511 180 L561 132 L610 154 L660 148 L708 185 L756 166" class="reader-bollinger-price"/>
                                        </g>
                                        <text x="66" y="306" class="reader-bollinger-small">Earlier</text>
                                        <text x="756" y="306" text-anchor="end" class="reader-bollinger-small">Later</text>
                                        <line x1="66" y1="326" x2="756" y2="326" class="reader-bollinger-phase-line"/>
                                        <line x1="66" y1="320" x2="66" y2="332" class="reader-bollinger-phase-tick"/>
                                        <line x1="756" y1="320" x2="756" y2="332" class="reader-bollinger-phase-tick"/>
                                        <text x="112" y="346" class="reader-bollinger-phase">Narrow bands</text>
                                        <text x="390" y="346" text-anchor="middle" class="reader-bollinger-phase">Widening bands</text>
                                        <text x="650" y="346" text-anchor="middle" class="reader-bollinger-phase">Narrowing again</text>
                                        <g class="reader-bollinger-legend">
                                            <line x1="292" y1="27" x2="316" y2="27" class="reader-bollinger-price"/><text x="323" y="31">Price</text>
                                            <line x1="370" y1="27" x2="394" y2="27" class="reader-bollinger-middle"/><text x="401" y="31">Middle band (SMA)</text>
                                            <line x1="530" y1="27" x2="554" y2="27" class="reader-bollinger-band"/><text x="561" y="31">Upper band</text>
                                            <line x1="650" y1="27" x2="674" y2="27" class="reader-bollinger-band"/><text x="681" y="31">Lower band</text>
                                        </g>
                                    </svg>
                                    <div class="reader-bollinger-observations">
                                        <div><strong>Narrow</strong><span>Lower recent volatility</span></div>
                                        <div><strong>Widening</strong><span>Volatility increasing</span></div>
                                        <div><strong>Narrowing</strong><span>Volatility decreasing</span></div>
                                    </div>
                                </div>`;
                        } else if (block.layout === "risk-reward") {
                            const entry = Number(block.entry), stop = Number(block.stop), target = Number(block.target);
                            const valid = Number.isFinite(entry) && Number.isFinite(stop) && Number.isFinite(target) && stop < entry && target > entry;
                            if (valid) {
                                const low = stop - 2, high = target + 2;
                                const top = 48, bottom = 292, axisX = 112, chartRight = 690;
                                const y = price => bottom - ((price - low) / (high - low)) * (bottom - top);
                                const yTarget = y(target), yEntry = y(entry), yStop = y(stop);
                                const ticks = [target, entry, stop].map(price => `<line x1="${axisX}" y1="${y(price)}" x2="${chartRight}" y2="${y(price)}" stroke="#cbd5e1" stroke-dasharray="5 5"/><text x="${axisX-14}" y="${y(price)+4}" text-anchor="end" fill="#475569" font-size="13">₹${price}</text>`).join("");
                                visual = `<div class="reader-risk-reward-wrap">
                                    <div class="reader-risk-reward-subtitle">Illustrative long-trade plan · fictional prices</div>
                                    <svg class="reader-risk-reward-svg" viewBox="0 0 760 360" role="img" aria-label="Risk and reward example: entry at 100 rupees, stop-loss at 95 rupees for 5 rupees planned risk, and target at 115 rupees for 15 rupees potential reward, a 1 to 3 ratio">
                                        <text x="${axisX}" y="25" fill="#334155" font-size="12" font-weight="600">Price per share</text>
                                        <line x1="${axisX}" y1="${top}" x2="${axisX}" y2="${bottom}" stroke="#94a3b8"/>
                                        ${ticks}
                                        <rect x="${axisX+1}" y="${yTarget}" width="250" height="${yEntry-yTarget}" rx="5" fill="#dcfce7" stroke="#16a34a"/>
                                        <rect x="${axisX+1}" y="${yEntry}" width="250" height="${yStop-yEntry}" rx="5" fill="#fee2e2" stroke="#dc2626"/>
                                        <line x1="${axisX}" y1="${yEntry}" x2="${chartRight}" y2="${yEntry}" stroke="#2563eb" stroke-width="2.5"/>
                                        <text x="${axisX+16}" y="${(yTarget+yEntry)/2-5}" fill="#166534" font-size="14" font-weight="700">Potential reward</text>
                                        <text x="${axisX+16}" y="${(yTarget+yEntry)/2+15}" fill="#166534" font-size="13">₹${target-entry} per share</text>
                                        <text x="${axisX+16}" y="${(yEntry+yStop)/2-4}" fill="#991b1b" font-size="13" font-weight="700">Planned risk</text>
                                        <text x="${axisX+16}" y="${(yEntry+yStop)/2+15}" fill="#991b1b" font-size="13">₹${entry-stop} per share</text>
                                        <text x="405" y="${yTarget-10}" fill="#166534" font-size="13" font-weight="700">Target · ₹${target}</text>
                                        <text x="405" y="${yEntry-10}" fill="#1d4ed8" font-size="13" font-weight="700">Entry · ₹${entry}</text>
                                        <text x="405" y="${yStop+20}" fill="#991b1b" font-size="13" font-weight="700">Stop-loss · ₹${stop}</text>
                                        <rect x="${chartRight-112}" y="${top+5}" width="104" height="42" rx="8" fill="#eff6ff" stroke="#bfdbfe"/>
                                        <text x="${chartRight-60}" y="${top+22}" text-anchor="middle" fill="#1e40af" font-size="11" font-weight="700">RISK : REWARD</text>
                                        <text x="${chartRight-60}" y="${top+39}" text-anchor="middle" fill="#1e40af" font-size="15" font-weight="700">1 : 3</text>
                                        <text x="${axisX}" y="333" fill="#64748b" font-size="11">The vertical distances show planned amounts, not the probability of either outcome.</text>
                                    </svg>
                                </div>`;
                            } else {
                                visual = `<p class="reader-diagram-caption">Risk-reward example requires a stop below entry and a target above entry.</p>`;
                            }
                        } else if (block.layout === "price-volume") {
                            const prices = (block.prices || []).map(Number);
                            const volumes = (block.volumes || []).map(Number);
                            const count = Math.min(prices.length, volumes.length);
                            const priceData = prices.slice(0, count), volumeData = volumes.slice(0, count);
                            const pMin = Math.min(...priceData), pMax = Math.max(...priceData);
                            const pPad = Math.max(1, (pMax - pMin) * 0.18);
                            const pLow = pMin - pPad, pHigh = pMax + pPad;
                            const vMax = Math.max(...volumeData) || 1;
                            const left = 76, right = 680, top = 64, priceBottom = 205, volumeTop = 258, volumeBottom = 338;
                            const xAt = i => left + (count <= 1 ? 0 : i * (right - left) / (count - 1));
                            const yPrice = v => priceBottom - ((v - pLow) / (pHigh - pLow)) * (priceBottom - top);
                            const pricePoints = priceData.map((v,i) => `${xAt(i)},${yPrice(v)}`).join(" ");
                            const grid = [0,1,2,3].map(i => {
                                const y = top + i * (priceBottom - top) / 3;
                                const value = pHigh - i * (pHigh - pLow) / 3;
                                return `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="4 5"/><text x="${left-12}" y="${y+4}" text-anchor="end" fill="#64748b" font-size="11">₹${value.toFixed(0)}</text>`;
                            }).join("");
                            const bars = volumeData.map((v,i) => {
                                const x = xAt(i), h = (v / vMax) * (volumeBottom - volumeTop);
                                return `<rect x="${x-13}" y="${volumeBottom-h}" width="26" height="${h}" rx="3" fill="#94a3b8"/><text x="${x}" y="${volumeBottom+18}" text-anchor="middle" fill="#64748b" font-size="10">${i+1}</text>`;
                            }).join("");
                            const volumeTicks = [0, .5, 1].map(f => {
                                const y = volumeBottom - f * (volumeBottom - volumeTop);
                                return `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3 5"/>`;
                            }).join("");
                            visual = `<div class="reader-price-volume-wrap">
                                <div class="reader-price-volume-legend"><span><i class="reader-pv-line"></i>Closing price</span><span><i class="reader-pv-bar"></i>Trading volume</span></div>
                                <svg class="reader-price-volume-svg" viewBox="0 0 740 390" role="img" aria-label="Illustrative closing price line above aligned trading volume bars for the same eight periods">
                                    <text x="${left}" y="27" fill="#334155" font-size="12" font-weight="600">Closing price (₹)</text>
                                    ${grid}
                                    <line x1="${left}" y1="${top}" x2="${left}" y2="${priceBottom}" stroke="#94a3b8"/>
                                    <line x1="${left}" y1="${priceBottom}" x2="${right}" y2="${priceBottom}" stroke="#94a3b8"/>
                                    <polyline points="${pricePoints}" fill="none" stroke="#2563eb" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
                                    ${priceData.map((v,i) => `<circle cx="${xAt(i)}" cy="${yPrice(v)}" r="4" fill="#2563eb" stroke="#fff" stroke-width="1.5"/>`).join("")}
                                    <text x="${left}" y="239" fill="#334155" font-size="12" font-weight="600">Trading volume (thousand shares)</text>
                                    ${volumeTicks}
                                    <line x1="${left}" y1="${volumeTop}" x2="${left}" y2="${volumeBottom}" stroke="#94a3b8"/>
                                    <line x1="${left}" y1="${volumeBottom}" x2="${right}" y2="${volumeBottom}" stroke="#94a3b8"/>
                                    ${bars}
                                    <text x="${left}" y="382" fill="#64748b" font-size="11">Period</text>
                                    <text x="${right}" y="382" text-anchor="end" fill="#64748b" font-size="11">Same periods, aligned</text>
                                </svg>
                            </div>`;
                        } else if (block.layout === "plot") {
                            const vals = (block.values || []).map(Number); const min = Math.min(...vals), max = Math.max(...vals); const span = Math.max(1,max-min);
                            const pts = vals.map((v,i) => `${40+i*(520/Math.max(1,vals.length-1))},${150-((v-min)/span)*105}`).join(" ");
                            const candles = vals.map((v,i) => `<line x1="${40+i*(520/Math.max(1,vals.length-1))}" x2="${40+i*(520/Math.max(1,vals.length-1))}" y1="${Math.max(25,145-((v-min)/span)*105-16)}" y2="${Math.min(158,145-((v-min)/span)*105+16)}" stroke="#64748b" stroke-width="2"/><rect x="${34+i*(520/Math.max(1,vals.length-1))}" y="${140-((v-min)/span)*105}" width="12" height="12" rx="2" fill="${i%2?'#2563eb':'#f59e0b'}"/>`).join("");
                            visual = `<div class="reader-plot-wrap"><svg class="reader-plot" viewBox="0 0 600 190" role="img" aria-label="${txt(block.plotType || 'Illustrative chart')}"><line x1="40" y1="20" x2="40" y2="155" stroke="#94a3b8"/><line x1="40" y1="155" x2="570" y2="155" stroke="#94a3b8"/><line x1="40" y1="55" x2="570" y2="55" stroke="#e2e8f0" stroke-dasharray="4 4"/><line x1="40" y1="105" x2="570" y2="105" stroke="#e2e8f0" stroke-dasharray="4 4"/>${block.plotType==='OHLC'||block.plotType==='Candlestick'?candles:`<polyline points="${pts}" fill="none" stroke="#2563eb" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`}</svg><div class="reader-plot-axis"><span>Earlier</span><span>Later</span></div></div>`;
                        } else {
                            const steps = Array.isArray(block.steps) ? block.steps : [];
                            visual = `<ol class="reader-diagram-steps">${steps.map((step,index) => `<li class="reader-diagram-step"><span class="reader-diagram-number" aria-hidden="true">${index+1}</span><div class="reader-diagram-step-content"><strong>${txt(step.title)}</strong><p>${txt(step.description)}</p></div></li>`).join("")}</ol>`;
                        }
                        markup += `<figure class="reader-diagram reader-diagram-${txt(block.layout || "flow")}" role="group" aria-label="${txt(block.title || "Learning diagram")}">${block.title ? `<figcaption class="reader-diagram-title">${txt(block.title)}</figcaption>` : ""}${visual}${block.caption ? `<p class="reader-diagram-caption">${txt(block.caption)}</p>` : ""}</figure>`;
                    }
                    else if (block.type === "p") markup += `<p class="reader-p">${block.value}</p>`;
                    else if (block.type === "story") markup += `<div class="reader-story-box">${block.value}</div>`;
                    else if (block.type === "tip") markup += `<div class="reader-tip-box">${block.value}</div>`;
                    else if (block.type === "example") markup += `<div class="reader-example-box">${block.value}</div>`;
                    else if (block.type === "warning") markup += `<div class="reader-warning-box">${block.value}</div>`;
                    else if (block.type === "fact") markup += `<div class="reader-fact-box">${block.value}</div>`;
                }
            });

            if (quizSectionOpen) {
                markup += `</div>`;
            }

            markup += `

<section class="lesson-share-card" aria-label="Share KiteLearn">
    <div class="lesson-share-mark" aria-hidden="true">
        <svg viewBox="0 0 48 48" role="presentation">
            <path d="M24 32V8m0 0-9 9m9-9 9 9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M10 26v12a3 3 0 0 0 3 3h22a3 3 0 0 0 3-3V26" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
        </svg>
    </div>
    <div class="lesson-share-content">
        <span class="lesson-share-eyebrow">PASS IT ON</span>
        <h3>Found this lesson useful?</h3>
        <p>Know someone who wants to understand investing? Share KiteLearn and help them take their first step with confidence.</p>
        <span class="lesson-share-note">Copies a short invitation and the KiteLearn link.</span>
    </div>
    <button id="share-kitelearn-btn" class="lesson-share-action" type="button">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 13V3m0 0L6.5 6.5M10 3l3.5 3.5M4 10.5v5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span>Copy invite message</span>
    </button>
</section>

`;

            markup += `
    <div class="reading-pagination-row">
        ${stateActiveLesson.previousLesson ? `<button class="brilliant-btn-secondary btn-sm" id="textbook-prev-trigger">← Previous</button>` : '<span></span>'}
        ${stateActiveLesson.nextLesson ? `<button class="brilliant-btn-primary btn-sm" id="textbook-next-trigger">Next Chapter →</button>` : `<button class="brilliant-btn-primary btn-sm" id="textbook-final-complete-trigger" ${getLessonProgress(assetId)?.status === "completed" ? "disabled" : ""}>${isEntireJourneyComplete() ? "View certificate" : getLessonProgress(assetId)?.status === "completed" ? "Final lesson completed" : "Mark final lesson complete"}</button>`}
    </div>
`;
            blockLessonRenderPayload.innerHTML = markup;

            // Return to the top when a new lesson is loaded.
            window.scrollTo({
                top: 0,
                behavior: "smooth"
            });

            const readBtn = document.getElementById("lesson-read-aloud-btn");

            if (readBtn) {
                readBtn.addEventListener("click", toggleReadAloud);
            }

            const shareBtn = document.getElementById("share-kitelearn-btn");

            if (shareBtn) {
                shareBtn.addEventListener("click", shareKiteLearn);
            }


            if (stateActiveLesson.previousLesson) {
                document.getElementById("textbook-prev-trigger").addEventListener(
                    "click",
                    () => handleLessonNavigation(stateActiveLesson.previousLesson)
                );
            }

            if (stateActiveLesson.nextLesson) {
                document.getElementById("textbook-next-trigger").addEventListener(
                    "click",
                    () => handleLessonNavigation(stateActiveLesson.nextLesson)
                );
            } else {
                document.getElementById("textbook-final-complete-trigger")?.addEventListener("click", async () => {
                    if (isEntireJourneyComplete()) {
                        window.triggerCompletionCertificate?.();
                        return;
                    }
                    const completed = await completeCurrentLesson();
                    if (completed && isEntireJourneyComplete()) window.triggerCompletionCertificate?.();
                    else if (completed) {
                        const button = document.getElementById("textbook-final-complete-trigger");
                        if (button) { button.textContent = "Final lesson completed"; button.disabled = true; }
                    }
                });
            }

            // Certificate access is gated by saved completion of every lesson.
            // Merely opening the final lesson never triggers it.

        } catch (error) {
            blockLessonRenderPayload.innerHTML = `<h3>Chapter content structural formatting exception triggered. Try alternative track!</h3>`;
        }
    }

    // ============================================
    // INTELLIGENT LESSON COMPLETION
    // ============================================

    function askLessonCompletion() {

        return new Promise(resolve => {

            const overlay = document.createElement("div");

            overlay.style.cssText = `
            position: fixed;
            inset: 0;
            background: rgba(15, 23, 42, 0.55);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
            z-index: 10000;
        `;

            const dialog = document.createElement("div");

            dialog.style.cssText = `
            width: 100%;
            max-width: 420px;
            background: white;
            border-radius: 16px;
            padding: 26px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.2);
            text-align: left;
        `;

            dialog.setAttribute("role", "dialog");
            dialog.setAttribute("aria-modal", "true");

            const heading = document.createElement("h3");
            heading.textContent = "Ready for the next lesson?";

            const message = document.createElement("p");
            message.textContent =
                "Would you like to mark this lesson as completed before continuing?";

            message.style.cssText = `
            color: #64748b;
            line-height: 1.6;
            margin: 12px 0 22px;
        `;

            const actions = document.createElement("div");

            actions.style.cssText = `
            display: flex;
            flex-direction: column;
            gap: 10px;
        `;

            const completeButton = document.createElement("button");
            completeButton.className = "brilliant-btn-primary full-width-btn";
            completeButton.textContent = "✓ Mark complete and continue";

            const continueButton = document.createElement("button");
            continueButton.className = "brilliant-btn-secondary full-width-btn";
            continueButton.textContent = "Continue without completing";

            function finish(markComplete) {
                overlay.remove();
                resolve(markComplete);
            }

            completeButton.addEventListener("click", () => finish(true));
            continueButton.addEventListener("click", () => finish(false));

            actions.append(completeButton, continueButton);
            dialog.append(heading, message, actions);
            overlay.appendChild(dialog);

            document.body.appendChild(overlay);

            completeButton.focus();

        });
    }


    async function completeCurrentLesson() {
        if (!stateActiveLesson?.id) return false;
        await refreshStudentProgress();
        if (getLessonProgress(stateActiveLesson.id)?.status === "completed") return true;
        try {
            await apiRequest("/api/progress/lesson", {
                method: "POST",
                body: JSON.stringify({ lessonId: stateActiveLesson.id, action: "complete" })
            });
            window.KiteLearnAnalytics?.track("lesson_complete", { lesson_id: stateActiveLesson.id });
            if (!studentProgress) await refreshStudentProgress();
            if (studentProgress) {
                let savedLesson = studentProgress.lessons.find(item => item.lesson_id === stateActiveLesson.id);
                if (!savedLesson) {
                    savedLesson = { lesson_id: stateActiveLesson.id };
                    studentProgress.lessons.push(savedLesson);
                }
                savedLesson.status = "completed";
                savedLesson.completed_at = new Date().toISOString();
            }
            const sidebarItem = document.querySelector(`[data-lesson-key-id="${stateActiveLesson.id}"]`);
            if (sidebarItem) {
                sidebarItem.classList.remove("lesson-is-in-progress", "lesson-not-started");
                sidebarItem.classList.add("lesson-is-complete");
                const label = sidebarItem.querySelector(".sidebar-lesson-state");
                if (label) label.textContent = "✓";
            }
            renderLearnerProgressOverview(appCurriculumRegistry);
            evaluateSavePointStateToken();
            renderLearnerRevisionSuggestions();
            return true;
        } catch (error) {
            alert("Unable to save lesson completion. Please try again.");
            console.error("Lesson completion failed:", error);
            return false;
        }
    }

    // Handle Previous / Next navigation
    async function handleLessonNavigation(targetId) {

        if (!stateActiveLesson) {
            shiftLessonPointerIndex(targetId);
            return;
        }

        const currentLessonId = stateActiveLesson.id;

        // Always check the latest saved progress before prompting
        await refreshStudentProgress();

        const currentProgress = getLessonProgress(currentLessonId);

        // Already completed: navigate immediately
        if (currentProgress?.status === "completed") {
            shiftLessonPointerIndex(targetId);
            return;
        }

        const shouldComplete = await askLessonCompletion();

        if (shouldComplete) {
            const completed = await completeCurrentLesson();
            if (!completed) return;
            if (isEntireJourneyComplete()) window.triggerCompletionCertificate?.();
        }

        shiftLessonPointerIndex(targetId);
    }

    function shiftLessonPointerIndex(targetId) {
        speechSynthesis.cancel();
        isReadingAloud = false;
        for (const currentModule of appCurriculumRegistry) {
            // Match both lesson IDs and lesson file paths.
            const matchingLesson = currentModule.lessons.find(
                lesson => lesson.id === targetId || lesson.file === targetId
            );
            if (matchingLesson) {
                if (currentModule.moduleId !== currentModuleScope.moduleId) {
                    enterTextbookEnvironment(currentModule, matchingLesson.file, matchingLesson.id);
                } else {
                    fetchAndParseTextbookSheet(matchingLesson.file, matchingLesson.id);
                }
                break;
            }
        }
    }

    // Radio-style quiz: one active choice per question, with immediate feedback.
    // Learners can change their choice; the previous choice is always cleared.
    const quizSaveTimers = new Map();

    window.selectQuizChoice = function (questionIndex, selectedAnswer, correctAnswer, elementNodeRef) {
        const questionContainer = elementNodeRef.closest(".quiz-question-block");
        if (!questionContainer) return;

        const choiceRows = questionContainer.querySelectorAll(".quiz-choice-row");
        const feedback = document.getElementById(`quiz-feedback-${questionIndex}`);
        const isCorrect = Number(selectedAnswer) === Number(correctAnswer);

        choiceRows.forEach(row => {
            row.classList.remove("is-selected", "is-correct", "is-incorrect");
            row.setAttribute("aria-checked", "false");
        });

        elementNodeRef.classList.add(isCorrect ? "is-correct" : "is-incorrect");
        elementNodeRef.setAttribute("aria-checked", "true");
        questionContainer.dataset.selectedAnswer = String(selectedAnswer);

        if (feedback) {
            const correctAnswerText = elementNodeRef.dataset.correctAnswerText || "the correct option";
            const explanation = elementNodeRef.dataset.explanation || "Review the related explanation in this lesson to reinforce the concept.";
            feedback.textContent = isCorrect
                ? `Correct. ${explanation}`
                : `Not quite. The correct answer is: ${correctAnswerText}. ${explanation}`;
            feedback.classList.toggle("is-correct", isCorrect);
            feedback.classList.toggle("is-incorrect", !isCorrect);
            feedback.classList.add("has-explanation");
        }

        const timerKey = `${stateActiveLesson.id}:${questionIndex}`;
        const existingTimer = quizSaveTimers.get(timerKey);
        if (existingTimer) clearTimeout(existingTimer);

        quizSaveTimers.set(timerKey, setTimeout(async () => {
            quizSaveTimers.delete(timerKey);
            const answerToSave = Number(questionContainer.dataset.selectedAnswer);

            try {
                const result = await apiRequest("/api/progress/quiz", {
                    method: "POST",
                    body: JSON.stringify({
                        lessonId: stateActiveLesson.id,
                        questionIndex,
                        selectedAnswer: answerToSave
                    })
                });

                if (!studentProgress) await refreshStudentProgress();

                if (studentProgress) {
                    studentProgress.quizAttempts.unshift({
                        lesson_id: result.lessonId,
                        question_id: result.questionId,
                        selected_answer: answerToSave,
                        is_correct: result.isCorrect ? 1 : 0,
                        attempted_at: new Date().toISOString()
                    });

                    renderLearnerProgressOverview(appCurriculumRegistry);
                }
            } catch (error) {
                if (feedback) {
                    feedback.textContent = "Selection shown, but saving failed. Please select an option again.";
                }
                console.error("Quiz answer save failed:", error);
            }
        }, 600));
    };

    async function routeToDashboardHubView() {

        const url = new URL(window.location);
        url.search = "";
        window.history.replaceState({}, "", url);

        speechSynthesis.cancel();
        isReadingAloud = false;
        canvasTextbook.classList.add("hidden");
        canvasMarketing.classList.add("hidden");
        document.body.classList.remove("learner-reading-mode");

        // Hide mobile navigation drawer components
        appSidebarSpine.classList.remove("drawer-open");
        mobileSidebarOverlay.classList.add("hidden");
        mobileMenuTriggerBtn.classList.add("hidden");

        canvasDashboard.classList.remove("hidden");
        btnNavDashboardBack.classList.add("hidden");
        await refreshStudentProgress();
        renderAuthenticatedHub(appCurriculumRegistry);
        initializeFeedbackPrompt();
    }

    // App Event Route Mapping Listeners
    function setupGlobalEventListeners() {
        btnNavProfileTrigger.addEventListener("click", openProfileModal);
        document.getElementById("profile-modal-close").addEventListener("click", closeProfileModal);
        profileModal.addEventListener("click", event => {
            if (event.target === profileModal) closeProfileModal();
        });
        document.getElementById("profile-theme").addEventListener("change", event => {
            applyThemePreference(event.target.value);
        });
        document.getElementById("profile-form").addEventListener("submit", async event => {
            event.preventDefault();
            const button = document.getElementById("profile-save-btn");
            const feedback = document.getElementById("profile-feedback");
            button.disabled = true;
            button.textContent = "Saving...";
            feedback.className = "kl-feedback hidden";
            try {
                const updated = await apiRequest("/api/profile", {
                    method: "POST",
                    body: JSON.stringify({
                        name: document.getElementById("profile-name").value,
                        theme: document.getElementById("profile-theme").value,
                        language: document.getElementById("profile-language").value
                    })
                });
                currentUser = updated.user;
                applyThemePreference(currentUser.theme || "system");
                feedback.textContent = "Your profile has been saved.";
                feedback.className = "kl-feedback kl-feedback--success";
                const dashboardHeading = document.querySelector(".dashboard-header-block h2");
                if (dashboardHeading) dashboardHeading.textContent = `Welcome, ${currentUser.name}`;
            } catch (error) {
                feedback.textContent = error.message;
                feedback.className = "kl-feedback kl-feedback--error";
            } finally {
                button.disabled = false;
                button.textContent = "Save changes";
            }
        });

        btnNavDashboardBack.addEventListener("click", routeToDashboardHubView);
        btnSidebarReturnHub.addEventListener("click", routeToDashboardHubView);

        brandLogoBtn.addEventListener("click", () => {
            if (!btnNavSignoutTrigger.classList.contains("hidden")) {
                routeToDashboardHubView();
            }
        });

        document.getElementById("form-action-register").addEventListener("submit", async (e) => {
            e.preventDefault();

            clearAuthError("register-error");

            const button = document.getElementById("btn-register-submit");

            const name = document.getElementById("field-register-name").value.trim();
            const email = document.getElementById("field-register-email").value.trim();
            const password = document.getElementById("field-register-password").value;
            const adultConfirmed = document.getElementById("field-register-adult")?.checked === true;
            if (!adultConfirmed) { showAuthError("register-error", "KiteLearn is intended for adults aged 18 or older."); return; }

            button.disabled = true;
            button.textContent = "Creating account...";

            try {
                await apiRequest("/api/register", {
                    method: "POST",
                    body: JSON.stringify({ name, email, password, adultConfirmed })
                });

                window.KiteLearnAnalytics?.track("sign_up", { method: "email" });
                document.getElementById("sent-email-placeholder").textContent = email;

                document.getElementById("modal-pane-register").classList.add("hidden");
                document.getElementById("modal-pane-success").classList.remove("hidden");

                document.getElementById("form-action-register").reset();

            } catch (error) {
                showAuthError("register-error", error.message);

            } finally {
                button.disabled = false;
                button.textContent = "Create Free Account";
            }
        });

        document.getElementById("form-action-login").addEventListener("submit", async (e) => {
            e.preventDefault();

            clearAuthError("login-error");

            const button = document.getElementById("btn-login-submit");

            const email = document.getElementById("field-login-email").value.trim();
            const password = document.getElementById("field-login-password").value;

            button.disabled = true;
            button.textContent = "Signing in...";

            try {
                const data = await apiRequest("/api/login", {
                    method: "POST",
                    body: JSON.stringify({ email, password })
                });

                await showAuthenticatedDashboard(data.user);
                window.KiteLearnAnalytics?.track("login", { method: "email" });
                openPendingLesson();

                document.getElementById("form-action-login").reset();

            } catch (error) {
                showAuthError("login-error", error.message);

            } finally {
                button.disabled = false;
                button.textContent = "Continue Learning";
            }
        });

        const forgotForm = document.getElementById("form-action-forgot");
        if (forgotForm) {
            forgotForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                clearAuthError("forgot-error");
                const success = document.getElementById("forgot-success");
                success.textContent = "";
                success.classList.add("hidden");
                const button = document.getElementById("btn-forgot-submit");
                const email = document.getElementById("field-forgot-email").value.trim();
                button.disabled = true;
                button.textContent = "Sending...";
                try {
                    const result = await apiRequest("/api/forgot-password", {
                        method: "POST", body: JSON.stringify({ email })
                    });
                    success.textContent = result.message || "If an account exists, reset instructions will be sent.";
                    success.classList.remove("hidden");
                    forgotForm.reset();
                } catch (error) {
                    showAuthError("forgot-error", error.message);
                } finally {
                    button.disabled = false;
                    button.textContent = "Send Reset Link";
                }
            });
        }

        btnNavSignoutTrigger.addEventListener("click", async () => {

            try {
                await apiRequest("/api/logout", {
                    method: "POST"
                });

                speechSynthesis.cancel();
                isReadingAloud = false;

                const url = new URL(window.location);
                url.search = "";
                window.history.replaceState({}, "", url);

                document.title = "KiteLearn | Learn Investing Simply";

                currentUser = null;
                stateActiveLesson = null;
                currentModuleScope = null;

                localStorage.removeItem("kitelearn_current_session");

                canvasDashboard.classList.add("hidden");
                canvasTextbook.classList.add("hidden");
                document.body.classList.remove("learner-reading-mode");

                btnNavSignoutTrigger.classList.add("hidden");
                btnNavProfileTrigger.classList.add("hidden");
                closeProfileModal();
                btnNavDashboardBack.classList.add("hidden");
                mobileMenuTriggerBtn.classList.add("hidden");

                searchWrapper.classList.add("hidden");

                appSidebarSpine.classList.remove("drawer-open");
                mobileSidebarOverlay.classList.add("hidden");

                canvasMarketing.classList.remove("hidden");
                btnNavAuthTrigger.classList.remove("hidden");

            } catch (error) {
                alert("Unable to sign out. Please try again.");
                console.error("Logout failed:", error);
            }
        });
    }

    // UI Modal Management Controllers
    window.openAuthModal = function (pane) {
        overlayAuthModalBackdrop.classList.remove("hidden");
        switchModalPane(pane || "login");
    };
    window.closeAuthModal = function () {
        overlayAuthModalBackdrop.classList.add("hidden");
        ["register", "login", "success", "forgot"].forEach(name => {
            const element = document.getElementById(`modal-pane-${name}`);
            if (element) element.classList.add("hidden");
        });
    };
    window.switchModalPane = function (pane) {
        ["register", "login", "success", "forgot"].forEach(name => {
            const element = document.getElementById(`modal-pane-${name}`);
            if (element) element.classList.toggle("hidden", name !== pane);
        });
        if (pane === "forgot") {
            const loginEmail = document.getElementById("field-login-email");
            const forgotEmail = document.getElementById("field-forgot-email");
            if (loginEmail && forgotEmail && loginEmail.value) forgotEmail.value = loginEmail.value;
        }
    };

    // Certificate renderer: fixed 3:2 artwork with proportional dynamic text overlays.
    function getCertificateDetails() {
        const learnerName = (currentUser && currentUser.name)
            ? currentUser.name.trim()
            : "KiteLearn Learner";
        const completionDate = new Date().toLocaleDateString("en-GB", {
            day: "numeric",
            month: "long",
            year: "numeric"
        });
        return { learnerName, completionDate };
    }

    window.triggerCompletionCertificate = function () {
        if (!isEntireJourneyComplete()) {
            console.warn("Certificate is available after all lessons are completed.");
            return;
        }
        const nameSlot = document.getElementById("cert-display-name");
        const dateSlot = document.getElementById("cert-display-date");
        const modalBackdrop = document.getElementById("certificate-modal-backdrop");
        const details = getCertificateDetails();

        if (nameSlot) nameSlot.textContent = details.learnerName;
        if (dateSlot) dateSlot.textContent = details.completionDate;
        if (modalBackdrop) {
            modalBackdrop.classList.remove("hidden");
            document.body.classList.add("certificate-modal-open");
        }
    };

    window.closeCertificateModal = function () {
        const modalBackdrop = document.getElementById("certificate-modal-backdrop");
        if (modalBackdrop) modalBackdrop.classList.add("hidden");
        document.body.classList.remove("certificate-modal-open");
    };

    window.downloadCompletionCertificate = async function () {
        const button = document.getElementById("cert-download-btn");
        const details = getCertificateDetails();
        const image = new Image();
        image.src = "images/certificate-template.png";

        const originalLabel = button ? button.innerHTML : "";
        if (button) {
            button.disabled = true;
            button.textContent = "Preparing certificate…";
        }

        try {
            if (!image.complete) {
                await new Promise((resolve, reject) => {
                    image.onload = resolve;
                    image.onerror = () => reject(new Error("Certificate artwork could not be loaded."));
                });
            }
            if (!image.naturalWidth || !image.naturalHeight) {
                throw new Error("Certificate artwork is unavailable.");
            }

            const scale = 2;
            const canvas = document.createElement("canvas");
            canvas.width = image.naturalWidth * scale;
            canvas.height = image.naturalHeight * scale;
            const context = canvas.getContext("2d");
            context.scale(scale, scale);
            context.drawImage(image, 0, 0);

            // Coordinates use the original 1536 × 1024 artwork coordinate system.
            const name = details.learnerName;
            let nameSize = 76;
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillStyle = "#101d3d";
            context.font = `700 ${nameSize}px Georgia, "Times New Roman", serif`;
            while (context.measureText(name).width > 900 && nameSize > 42) {
                nameSize -= 2;
                context.font = `700 ${nameSize}px Georgia, "Times New Roman", serif`;
            }
            context.fillText(name, 768, 410, 920);

            context.fillStyle = "#102044";
            context.font = '700 30px Arial, Helvetica, sans-serif';
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillText(details.completionDate, 1135, 820, 390);

            context.fillStyle = "#475569";
            context.font = '16px Arial, Helvetica, sans-serif';
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillText("KiteLearn course-completion acknowledgement only · Not an accredited certification", 768, 970, 1380);

            const blob = await new Promise((resolve, reject) => {
                canvas.toBlob(value => value ? resolve(value) : reject(new Error("Could not create certificate image.")), "image/png");
            });
            const objectUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = objectUrl;
            link.download = `KiteLearn-Certificate-${details.learnerName.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "Learner"}.png`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(objectUrl);
        } catch (error) {
            console.error("Certificate download failed:", error);
            alert("The certificate could not be downloaded. Please try again.");
        } finally {
            if (button) {
                button.disabled = false;
                button.innerHTML = originalLabel || "↓ Download certificate";
            }
        }
    };

    // Dispatches background tracking analytics to Cloudflare functions framework silently
    async function captureVisitorAnalytics() {
        try {
            await fetch("_worker.js", {
                method: "POST",
                headers: { "Content-Type": "application/json" }
            });
        } catch (e) {
            console.warn("Analytics pipeline offline.");
        }
    }

    // =========================================================================
    // GLOBAL DARK MODE CONTROLLER ENGINE
    // =========================================================================
    const darkModeToggles = document.querySelectorAll(".platform-dark-mode-toggle");

    function updateDarkModeUIState(isDark) {

        darkModeToggles.forEach(btn => {

            if (!btn) return;

            btn.setAttribute(
                "aria-label",
                isDark ? "Switch to light mode" : "Switch to dark mode"
            );

            btn.setAttribute(
                "title",
                isDark ? "Switch to light mode" : "Switch to dark mode"
            );

            btn.classList.toggle("is-dark", isDark);
        });
    }

    function initializeDarkModeTheme() {
        const savedTheme = localStorage.getItem("theme") || "system";
        applyThemePreference(savedTheme);
    }

    darkModeToggles.forEach(toggleBtn => {
        if (toggleBtn) {
            toggleBtn.addEventListener("click", () => {
                const turningDark = !document.documentElement.classList.contains("dark");
                if (turningDark) {
                    document.documentElement.classList.add("dark");
                    localStorage.setItem("theme", "dark");
                    updateDarkModeUIState(true);
                    if (currentUser) saveThemePreference("dark");
                } else {
                    document.documentElement.classList.remove("dark");
                    localStorage.setItem("theme", "light");
                    updateDarkModeUIState(false);
                    if (currentUser) saveThemePreference("light");
                }
            });
        }
    });

    function buildSearchIndex(curriculum) {

        lessonSearchIndex = [];

        curriculum.forEach(module => {

            module.lessons.forEach(lesson => {

                lessonSearchIndex.push({

                    id: lesson.id,
                    title: lesson.title,
                    module: module.moduleName,
                    file: lesson.file

                });

            });

        });

        //console.log("Search Index Built:", lessonSearchIndex.length);
        //console.log(lessonSearchIndex);

    }

    function clearSearchResults() {

        searchDropdown.innerHTML = "";
        searchDropdown.classList.add("hidden");

    }

    function renderSearchResults(results) {

        searchDropdown.innerHTML = "";

        if (results.length === 0) {

            searchDropdown.classList.add("hidden");
            return;

        }

        results.forEach(result => {

            const item = document.createElement("div");

            item.className = "search-result-item";

            item.innerHTML = `
        <strong>${result.title}</strong>
        <div class="search-module-name">${result.module}</div>
    `;

            item.addEventListener("click", () => {

                openLessonFromSearch(result);

            });

            searchDropdown.appendChild(item);

        });

        searchDropdown.classList.remove("hidden");

    }

    function openLessonFromSearch(result) {

        // Find which module owns this lesson
        const module = appCurriculumRegistry.find(m =>
            m.lessons.some(l => l.id === result.id)
        );

        if (!module) return;

        // Close search UI
        searchInput.value = "";
        clearSearchResults();

        // Reuse existing navigation
        enterTextbookEnvironment(
            module,
            result.file,
            result.id
        );

    }

    function toggleReadAloud() {

        const button = document.getElementById("lesson-read-aloud-btn");

        if (!button) return;

        // Stop if already reading
        if (isReadingAloud) {

            speechSynthesis.cancel();

            isReadingAloud = false;

            button.innerHTML = "🔊 Listen";

            return;
        }

        let lessonText = `${stateActiveLesson.title}.\n\n`;

        stateActiveLesson.blocks.forEach(block => {

            if (
                block.type === "p" ||
                block.type === "story" ||
                block.type === "tip" ||
                block.type === "example" ||
                block.type === "warning" ||
                block.type === "fact"
            ) {
                const cleanText = block.value.replace(/<[^>]*>/g, "");
                lessonText += cleanText + "\n\n";
            }

        });

        speechUtterance = new SpeechSynthesisUtterance(lessonText);

        speechUtterance.rate = 1;
        speechUtterance.pitch = 1;
        speechUtterance.volume = 1;

        speechUtterance.onstart = () => {

            isReadingAloud = true;

            button.innerHTML = "⏹ Stop";

        };

        speechUtterance.onend = () => {

            isReadingAloud = false;

            button.innerHTML = "🔊 Listen";

        };

        speechUtterance.onerror = () => {

            isReadingAloud = false;

            button.innerHTML = "🔊 Listen";

        };

        speechSynthesis.speak(speechUtterance);

    }

    function getCompletedLessonCount() {
        return (studentProgress?.lessons || []).filter(item => item.status === "completed").length;
    }

    let feedbackPromptCheckInFlight = false;

    function ensureFeedbackPromptModal() {
        let modal = document.getElementById("kitelearn-feedback-modal");
        if (modal) return modal;
        modal = document.createElement("div");
        modal.id = "kitelearn-feedback-modal";
        modal.className = "kl-feedback-modal hidden";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("aria-labelledby", "kl-feedback-modal-title");
        modal.innerHTML = `
            <div class="kl-feedback-dialog">
                <button type="button" class="kl-feedback-close" aria-label="Close feedback">×</button>
                <div class="kl-feedback-modal-eyebrow">A QUICK CHECK-IN</div>
                <h2 id="kl-feedback-modal-title">How's your learning journey going?</h2>
                <p class="kl-feedback-modal-copy">We'd love to know how useful KiteLearn has been so far. Your honest feedback helps us make learning investing simpler.</p>
                <div class="kl-feedback-modal-stars" role="group" aria-label="Rate your KiteLearn experience">
                    ${[1,2,3,4,5].map(value => `<button type="button" class="kl-feedback-modal-star" data-feedback-rating="${value}" aria-label="${value} out of 5 stars" aria-pressed="false">★</button>`).join("")}
                </div>
                <label class="kl-feedback-modal-label" for="kl-feedback-modal-comment">Anything you'd like us to improve? <span>(optional)</span></label>
                <textarea id="kl-feedback-modal-comment" maxlength="500" rows="3" placeholder="Share a thought or suggestion..."></textarea>
                <div class="kl-feedback-modal-status" aria-live="polite"></div>
                <div class="kl-feedback-modal-actions">
                    <button type="button" class="kl-feedback-later">Maybe later</button>
                    <button type="button" class="kl-feedback-submit" disabled>Submit feedback</button>
                </div>
            </div>`;
        document.body.appendChild(modal);
        let selectedRating = 0;
        const stars = [...modal.querySelectorAll("[data-feedback-rating]")];
        const submit = modal.querySelector(".kl-feedback-submit");
        const status = modal.querySelector(".kl-feedback-modal-status");
        const close = () => {
            modal.classList.add("hidden");
            document.body.classList.remove("feedback-modal-open");
        };
        const paint = () => stars.forEach(star => {
            const value = Number(star.dataset.feedbackRating);
            star.classList.toggle("is-selected", value <= selectedRating);
            star.setAttribute("aria-pressed", String(value === selectedRating));
        });
        stars.forEach(star => star.addEventListener("click", () => {
            selectedRating = Number(star.dataset.feedbackRating);
            paint();
            submit.disabled = false;
        }));
        const dismiss = async () => {
            close();
        };
        modal.querySelector(".kl-feedback-close").addEventListener("click", dismiss);
        modal.querySelector(".kl-feedback-later").addEventListener("click", dismiss);
        modal.addEventListener("click", event => { if (event.target === modal) dismiss(); });
        document.addEventListener("keydown", event => {
            if (event.key === "Escape" && !modal.classList.contains("hidden")) close();
        });
        submit.addEventListener("click", async () => {
            if (!selectedRating || submit.disabled) return;
            submit.disabled = true;
            status.textContent = "Saving your feedback...";
            try {
                await apiRequest("/api/feedback/rating", {
                    method: "POST",
                    body: JSON.stringify({ rating: selectedRating, comment: modal.querySelector("#kl-feedback-modal-comment").value })
                });
                status.textContent = "Thank you. Your feedback has been saved.";
                submit.textContent = "Saved";
                window.setTimeout(close, 900);
            } catch (error) {
                status.textContent = error.message || "Unable to save feedback. Please try again.";
                submit.disabled = false;
            }
        });
        return modal;
    }

    async function initializeFeedbackPrompt() {
        if (feedbackPromptCheckInFlight || !currentUser || !canvasDashboard || canvasDashboard.classList.contains("hidden")) return;
        const completedCount = getCompletedLessonCount();
        if (completedCount < 5) return;
        feedbackPromptCheckInFlight = true;
        try {
            const state = await apiRequest("/api/feedback/prompt");
            if (state.hasRating || !Array.isArray(state.promptedMilestones)) return;
            const milestones = [5, 15, 30, 50, 70, 90];
            const milestone = milestones.filter(value => completedCount >= value && !state.promptedMilestones.includes(value)).pop();
            if (!milestone) return;
            // Record the prompt before displaying it so dismissing or refreshing cannot repeat it.
            await apiRequest("/api/feedback/prompt", {
                method: "POST",
                body: JSON.stringify({ milestone })
            });
            const modal = ensureFeedbackPromptModal();
            modal.classList.remove("hidden");
            document.body.classList.add("feedback-modal-open");
            modal.querySelector(".kl-feedback-modal-star")?.focus();
        } catch (error) {
            console.warn("Unable to initialize feedback prompt:", error);
        } finally {
            feedbackPromptCheckInFlight = false;
        }
    }

    function shareKiteLearn() {

        const shareText =
            `I've been using KiteLearn to learn the stock market.

If you're a beginner and want to understand investing one concept at a time, you might find it useful too.

https://kitelearn.in`;

        if (navigator.clipboard) {
            navigator.clipboard.writeText(shareText);
        }

        const btn = document.getElementById("share-kitelearn-btn");

        if (!btn) return;

        const label = btn.querySelector("span");
        if (!label) return;
        const originalText = label.textContent;
        label.textContent = "Copied!";
        btn.classList.add("is-copied");

        setTimeout(() => {
            label.textContent = originalText;
            btn.classList.remove("is-copied");
        }, 2000);

    }

    // Fire theme setup immediately
    initializeDarkModeTheme();

    // Fire log calculation instantly during platform layout generation lifecycle
    captureVisitorAnalytics();

    initializeSystemLifecycle();

    searchInput.addEventListener("input", () => {

        const query = searchInput.value.trim().toLowerCase();

        if (query.length === 0) {

            clearSearchResults();
            return;

        }

        const results = lessonSearchIndex.filter(lesson =>

            lesson.title.toLowerCase().includes(query)

        ).slice(0, 8);

        renderSearchResults(results);

    });

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("service-worker.js");
    }
});
