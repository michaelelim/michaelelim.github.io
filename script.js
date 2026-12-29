// LimTools Party Games — shared behaviour
const LIMTOOLS_CONFIG = {
    analytics: {
        // Optional anonymous endpoint you control. Leave empty for local-only counts.
        endpoint: ''
    }
};

document.addEventListener('DOMContentLoaded', () => {
    const config = LIMTOOLS_CONFIG;

    // ---------- Scrollspy for sticky nav ----------
    const navLinks = Array.from(document.querySelectorAll('.site-nav__link[data-nav]'));
    const searchSections = Array.from(document.querySelectorAll('.tools-section[data-section]'));
    const navSections = Array.from(document.querySelectorAll('section[data-nav-section], .tools-section[data-section]'));

    const setActiveNav = (id) => {
        navLinks.forEach((link) => {
            if (link.dataset.nav === id) {
                link.setAttribute('aria-current', 'true');
            } else {
                link.removeAttribute('aria-current');
            }
        });
    };

    if (navSections.length && navLinks.length) {
        let ticking = false;
        const sectionKey = (section) => section.dataset.section || section.id;
        const updateActive = () => {
            const offset = (document.querySelector('.site-nav')?.offsetHeight || 64) + 48;
            let active = sectionKey(navSections[0]);
            for (const section of navSections) {
                if (section.getBoundingClientRect().top <= offset) {
                    active = sectionKey(section);
                }
            }
            setActiveNav(active);
            ticking = false;
        };

        const onScroll = () => {
            if (!ticking) {
                ticking = true;
                window.requestAnimationFrame(updateActive);
            }
        };

        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll);
        updateActive();
    }

    // ---------- Lightweight search ----------
    const searchInput = document.getElementById('tool-search');
    const emptyState = document.getElementById('empty-state');

    const applySearch = () => {
        const query = (searchInput?.value || '').trim().toLowerCase();
        let visibleTotal = 0;

        searchSections.forEach((section) => {
            const sectionCards = Array.from(section.querySelectorAll('.tool-card[data-group]'));
            let visibleInSection = 0;

            sectionCards.forEach((card) => {
                const haystack = [
                    card.querySelector('.tool-name')?.textContent || '',
                    card.querySelector('.tool-desc')?.textContent || '',
                    card.querySelector('.tool-category')?.textContent || '',
                    card.querySelector('.tool-meta')?.textContent || '',
                    card.dataset.group || ''
                ].join(' ').toLowerCase();

                const matches = !query || haystack.includes(query);
                card.classList.toggle('is-hidden', !matches);
                if (matches) {
                    visibleInSection += 1;
                    visibleTotal += 1;
                }
            });

            section.hidden = visibleInSection === 0;
            const count = section.querySelector('[data-count]');
            if (count) {
                count.textContent = `${visibleInSection} ${visibleInSection === 1 ? 'game' : 'games'}`;
            }
        });

        if (emptyState) {
            emptyState.hidden = visibleTotal !== 0;
        }
    };

    if (searchInput) {
        searchInput.addEventListener('input', applySearch);
        searchInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && searchInput.value) {
                searchInput.value = '';
                applySearch();
            }
        });
    }

    // ---------- Search keyboard shortcut ----------
    const searchKbd = document.getElementById('search-kbd');
    const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');
    if (searchKbd) {
        searchKbd.textContent = isMac ? '⌘K' : 'Ctrl K';
    }
    document.addEventListener('keydown', (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            if (searchInput) {
                searchInput.focus();
                searchInput.select();
            }
        }
    });

    // ---------- Featured carousel ----------
    // Rotates between two party picks. Pauses on hover/focus and stays static
    // when the visitor prefers reduced motion.
    const featured = document.getElementById('featured');
    if (featured) {
        const slides = Array.from(featured.querySelectorAll('[data-featured-slide]'));
        const dots = Array.from(featured.querySelectorAll('[data-featured-dot]'));
        const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let current = 0;
        let timer = null;

        const showSlide = (index) => {
            current = (index + slides.length) % slides.length;
            slides.forEach((slide, i) => {
                slide.hidden = i !== current;
                if (i === current) {
                    slide.style.animation = 'none';
                    void slide.offsetWidth;
                    slide.style.animation = '';
                }
            });
            dots.forEach((dot, i) => {
                dot.setAttribute('aria-selected', i === current ? 'true' : 'false');
            });
        };

        const stopRotation = () => {
            if (timer) {
                window.clearInterval(timer);
                timer = null;
            }
        };

        const startRotation = () => {
            if (reduceMotion || slides.length < 2 || timer) return;
            timer = window.setInterval(() => showSlide(current + 1), 7000);
        };

        dots.forEach((dot, i) => {
            dot.addEventListener('click', () => {
                showSlide(i);
                stopRotation();
                startRotation();
            });
        });

        featured.addEventListener('mouseenter', stopRotation);
        featured.addEventListener('mouseleave', startRotation);
        featured.addEventListener('focusin', stopRotation);
        featured.addEventListener('focusout', startRotation);
        featured.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowRight') {
                showSlide(current + 1);
                dots[current]?.focus();
            } else if (event.key === 'ArrowLeft') {
                showSlide(current - 1);
                dots[current]?.focus();
            }
        });
        startRotation();
    }

    // ---------- Privacy-friendly engagement analytics ----------
    // No cookies, no personal data, no third-party scripts. Counts are kept
    // locally and can optionally be forwarded to an endpoint you control.
    const Analytics = (() => {
        const STORAGE_KEY = 'limtools:analytics:v1';
        const dnt = navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;
        const endpoint = config.analytics && config.analytics.endpoint;
        const enabled = !dnt;

        const emptyState = () => ({ cardClicks: {}, sectionViews: {}, updatedAt: null });

        const load = () => {
            try {
                const raw = window.localStorage.getItem(STORAGE_KEY);
                if (!raw) return emptyState();
                const parsed = JSON.parse(raw);
                return {
                    cardClicks: parsed.cardClicks || {},
                    sectionViews: parsed.sectionViews || {},
                    updatedAt: parsed.updatedAt || null
                };
            } catch (error) {
                return emptyState();
            }
        };

        let state = load();

        const save = () => {
            state.updatedAt = new Date().toISOString();
            try {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
            } catch (error) {
                // Storage can be unavailable in private mode; tracking is best-effort.
            }
        };

        const forward = (eventName, payload) => {
            if (!endpoint || typeof window.fetch !== 'function') return;
            window.fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ event: eventName, ...payload }),
                keepalive: true
            }).catch(() => {});
        };

        const track = (eventName, payload) => {
            if (!enabled) return;
            window.dispatchEvent(new CustomEvent('limtools:engagement', { detail: { event: eventName, ...payload } }));
            forward(eventName, payload);
        };

        return {
            trackCardClick(tool, section) {
                if (!enabled) return;
                const key = `${section || 'unknown'}::${tool}`;
                state.cardClicks[key] = (state.cardClicks[key] || 0) + 1;
                save();
                track('card_click', { tool, section, count: state.cardClicks[key] });
            },
            trackSectionView(section) {
                if (!enabled) return;
                state.sectionViews[section] = (state.sectionViews[section] || 0) + 1;
                save();
                track('section_view', { section, count: state.sectionViews[section] });
            },
            getSummary() {
                return JSON.parse(JSON.stringify(state));
            },
            reset() {
                state = emptyState();
                try {
                    window.localStorage.removeItem(STORAGE_KEY);
                } catch (error) {
                    // ignore storage errors
                }
            },
            enabled
        };
    })();

    window.LimToolsAnalytics = Analytics;

    // ---------- Notification list (mailto, no third-party form service) ----------
    const notifyForm = document.getElementById('notify-form');
    if (notifyForm) {
        notifyForm.addEventListener('submit', (event) => {
            event.preventDefault();
            const emailInput = document.getElementById('notify-email');
            const status = document.getElementById('notify-status');
            const email = (emailInput?.value || '').trim();
            if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                if (status) status.textContent = 'Please enter a valid email address.';
                emailInput?.focus();
                return;
            }
            const subject = encodeURIComponent('Add me to the Outinlimbo Games notification list');
            const body = encodeURIComponent(`Hi Michael,\n\nPlease add me to the Outinlimbo Games notification list.\n\nEmail: ${email}\n\nThanks!`);
            window.location.href = `mailto:michaelelim@gmail.com?subject=${subject}&body=${body}`;
            if (status) status.textContent = 'Opening your email app — send the message to finish joining.';
            notifyForm.reset();
        });
    }

    document.addEventListener('click', (event) => {
        const card = event.target.closest('.tool-card[data-group]');
        if (!card) return;
        const tool = card.querySelector('.tool-name')?.textContent?.trim() || 'unknown';
        const section = card.closest('[data-section]')?.dataset.section || card.dataset.group;
        Analytics.trackCardClick(tool, section);
    });

    if (Analytics.enabled && 'IntersectionObserver' in window) {
        const viewTimers = new Map();
        const seen = new Set();
        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                const section = entry.target.dataset.section;
                if (!section) return;
                if (entry.isIntersecting) {
                    if (seen.has(section)) return;
                    viewTimers.set(section, window.setTimeout(() => {
                        seen.add(section);
                        Analytics.trackSectionView(section);
                    }, 2000));
                } else {
                    const timer = viewTimers.get(section);
                    if (timer) {
                        window.clearTimeout(timer);
                        viewTimers.delete(section);
                    }
                }
            });
        }, { threshold: 0.35 });
        searchSections.forEach((section) => observer.observe(section));
    }
});
