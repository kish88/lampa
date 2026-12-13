/*
 * Плагин Lampa: вкладка «Русское», версия 2.5.0
 *
 * Прокрутку, пульт, постеры, рейтинг на карточках, меню по долгому нажатию,
 * кнопку «Ещё» и пустой экран обеспечивает сама Lampa.
 * Здесь только список подборок, загрузка данных и рейтинги КиноПоиска / IMDb.
 * Для них нужен бесплатный ключ kinopoiskapiunofficial.tech (вводится в настройках).
 */
(() => {
    'use strict';

    const PLUGIN_NAME = 'rus_custom_tab';
    const VERSION = '2.5.0';
    const MENU_TITLE = 'Русское';

    const ROWS_PER_PORTION = 4;      // сколько рядов грузить за раз
    const MIN_ROWS_ON_SCREEN = 3;    // если пришло меньше, сразу берём следующую порцию
    const CACHE_MINUTES = 60 * 6;    // срок кэша ответов
    const TIMEOUT_MS = 10000;

    // Новости, реалити, ток-шоу
    const CUB_PAGES = 10;            // сколько страниц «сейчас смотрят» из Lampa просматривать
    const ROW_SIZE = 20;             // сколько карточек в ряду «Сейчас смотрят»

    const EXCLUDE_TV_GENRES = '10763,10764,10767';

    // ID онлайн-кинотеатров (networks) в базе TMDB
    const NETWORKS = [
        ['Сериалы START', '2493'],
        ['Сериалы PREMIER', '2859'],
        ['Сериалы КиноПоиск', '3827'],
        ['Сериалы Иви', '3923'],
        ['Сериалы Wink и KION', '3871|4085']
    ];

    const KEY_SETTING = 'rus_kp_api_key';
    const RATINGS_STORE = 'rus_kp_ratings';
    const DAY_MS = 1000 * 60 * 60 * 24;
    const FOUND_DAYS = 7;            // сколько хранить найденный рейтинг
    const MISSING_DAYS = 1;          // когда повторно искать ненайденный
    const MAX_STORED = 1500;
    const REQUEST_GAP_MS = 300;      // пауза между запросами, чтобы не превысить лимит сервиса

    const ICON = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
            <line x1="8" y1="21" x2="16" y2="21"></line>
            <line x1="12" y1="17" x2="12" y2="21"></line>
        </svg>`;

    /* ---------- Подборки: чтобы добавить или убрать ряд, правьте только этот список ---------- */

    function formatDate(date) {
        const pad = (n) => String(n).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    }

    function daysAgo(days) {
        const date = new Date();
        date.setDate(date.getDate() - days);
        return formatDate(date);
    }

    function movies(title, query) {
        return { title, method: 'movie', url: `discover/movie?with_origin_country=RU&${query}` };
    }

    function series(title, query) {
        return { title, method: 'tv', url: `discover/tv?without_genres=${EXCLUDE_TV_GENRES}&${query}` };
    }

    function getCategories() {
        const today = daysAgo(0);
        const yearAgo = daysAgo(365);
        const russian = 'with_origin_country=RU';

        return [
            // смешанный ряд: фильмы и сериалы по очереди.
            // Число оценок — замена числу просмотров, которого TMDB не даёт
            {
                title: 'Популярное за год',
                mix: [
                    movies('', `primary_release_date.gte=${yearAgo}&primary_release_date.lte=${today}&sort_by=vote_count.desc`),
                    series('', `${russian}&air_date.gte=${yearAgo}&air_date.lte=${today}&sort_by=vote_count.desc`)
                ]
            },

            // cub — сначала то, что смотрят в Lampa, остальные места заполняются из TMDB
            Object.assign(movies('Сейчас смотрят: фильмы',
                `primary_release_date.lte=${today}&sort_by=popularity.desc`), { cub: 'movie' }),
            Object.assign(series('Сейчас смотрят: сериалы',
                `${russian}&air_date.gte=${daysAgo(7)}&air_date.lte=${today}&sort_by=popularity.desc`), { cub: 'tv' }),

            movies('Новинки: фильмы',
                `primary_release_date.gte=${yearAgo}&primary_release_date.lte=${today}&vote_count.gte=1&sort_by=primary_release_date.desc`),
            series('Новинки: сериалы',
                `${russian}&first_air_date.gte=${yearAgo}&first_air_date.lte=${today}&vote_count.gte=1&sort_by=first_air_date.desc`),

            movies('Высокий рейтинг: фильмы', 'vote_count.gte=100&sort_by=vote_average.desc'),
            series('Высокий рейтинг: сериалы', `${russian}&vote_count.gte=30&sort_by=vote_average.desc`),

            ...NETWORKS.map(([title, id]) => series(title, `with_networks=${id}&sort_by=popularity.desc`)),

            // проекты VK и VK Видео (networks 6881 и 8673), вместе с шоу
            {
                title: 'VK Видео: сериалы и шоу',
                method: 'tv',
                url: 'discover/tv?with_networks=6881|8673&sort_by=popularity.desc'
            },

            movies('Российские мультфильмы', 'with_genres=16&sort_by=popularity.desc')
        ];
    }

    /* ---------- Рейтинги КиноПоиска и IMDb ---------- */

    function createRatings() {
        const network = new Lampa.Reguest();
        const queue = [];
        const waiting = {};
        let timer = null;
        let blocked = false;         // неверный ключ или кончился дневной лимит

        const readStore = () => Object.assign({}, Lampa.Storage.get(RATINGS_STORE, '{}'));

        function save(id, entry) {
            const store = readStore();
            store[id] = entry;

            const ids = Object.keys(store);
            if (ids.length > MAX_STORED) {
                ids.sort((a, b) => store[a].time - store[b].time)
                    .slice(0, ids.length - MAX_STORED)
                    .forEach((old) => delete store[old]);
            }

            Lampa.Storage.set(RATINGS_STORE, store);
        }

        const normalize = (text) => String(text || '')
            .toLowerCase()
            .replace(/ё/g, 'е')
            .replace(/[^a-zа-я0-9]/g, '');

        // Берём только уверенное совпадение: название, год и тип. Иначе лучше без рейтинга, чем чужой
        function findMatch(items, job) {
            const titles = [job.title, job.original].map(normalize).filter(Boolean);

            return items.find((item) => {
                const isSeries = ['TV_SERIES', 'MINI_SERIES', 'TV_SHOW'].indexOf(item.type) >= 0;
                const names = [item.nameRu, item.nameOriginal, item.nameEn].map(normalize);

                return isSeries === (job.method === 'tv')
                    && Math.abs(Number(item.year) - job.year) <= 1
                    && names.some((name) => titles.indexOf(name) >= 0);
            });
        }

        function finish(job, entry) {
            const callbacks = waiting[job.id] || [];
            delete waiting[job.id];
            if (entry) callbacks.forEach((callback) => callback(entry));
        }

        function next() {
            timer = null;

            const job = queue.shift();
            const key = String(Lampa.Storage.get(KEY_SETTING, '') || '').trim();

            if (!job || !key || blocked) return;

            const url = 'https://kinopoiskapiunofficial.tech/api/v2.2/films'
                + `?keyword=${encodeURIComponent(job.title)}&yearFrom=${job.year - 1}&yearTo=${job.year + 1}`;

            network.silent(url, (response) => {
                const match = findMatch((response && response.items) || [], job);
                const entry = {
                    kp: (match && match.ratingKinopoisk) || 0,
                    imdb: (match && match.ratingImdb) || 0,
                    time: Date.now()
                };

                save(job.id, entry);
                finish(job, entry);
            }, (error) => {
                const status = error && error.status;

                if (status === 401 || status === 402) {
                    blocked = true;
                    queue.length = 0;
                    Lampa.Noty.show(status === 401
                        ? 'КиноПоиск: неверный API-ключ'
                        : 'КиноПоиск: дневной лимит запросов исчерпан');
                }

                finish(job, null);   // ошибку не запоминаем, попробуем в другой раз
            }, false, {
                timeout: TIMEOUT_MS,
                headers: { 'X-API-KEY': key }
            });

            timer = setTimeout(next, REQUEST_GAP_MS);
        }

        return {
            get(data, method, callback) {
                const id = `${method}_${data.id}`;
                const entry = readStore()[id];

                if (entry) {
                    const days = entry.kp || entry.imdb ? FOUND_DAYS : MISSING_DAYS;
                    if (Date.now() - entry.time < days * DAY_MS) return callback(entry);
                }

                const title = data.title || data.name;
                const year = parseInt(data.release_date || data.first_air_date, 10);

                if (blocked || !title || !year || !Lampa.Storage.get(KEY_SETTING, '')) return;
                if (waiting[id]) return waiting[id].push(callback);

                waiting[id] = [callback];
                queue.push({ id, method, title, year, original: data.original_title || data.original_name });

                if (!timer) next();
            },

            destroy() {
                clearTimeout(timer);
                queue.length = 0;
                network.clear();
            }
        };
    }

    // Меняет оценку TMDB на постере на КиноПоиск, а если её нет — на IMDb
    function showRating(card, entry) {
        const value = entry.kp || entry.imdb;
        const view = card.html && card.html.querySelector('.card__view');

        if (!value || !view) return;

        let badge = view.querySelector('.card__vote');

        if (!badge) {
            badge = document.createElement('div');
            badge.classList.add('card__vote');
            view.appendChild(badge);
        }

        badge.textContent = `${entry.kp ? 'КП' : 'IMDb'} ${Number(value).toFixed(1)}`;
    }

    function addSettings() {
        Lampa.SettingsApi.addComponent({
            component: PLUGIN_NAME,
            name: MENU_TITLE,
            icon: ICON
        });

        Lampa.SettingsApi.addParam({
            component: PLUGIN_NAME,
            param: { name: KEY_SETTING, type: 'input', values: '', default: '' },
            field: {
                name: 'API-ключ КиноПоиска',
                description: 'Бесплатный ключ с kinopoiskapiunofficial.tech. Без него на постерах оценка TMDB'
            }
        });
    }

    /* ---------- Экран ---------- */

    function RusContentComponent(object) {
        const network = new Lampa.Reguest();
        const screen = Lampa.Maker.make('Main', object);
        const ratings = createRatings();
        let queue = [];

        // Карточки одной подборки. Ошибка даёт пустой список и не мешает остальным
        function loadCards(category, done) {
            const lang = Lampa.Storage.field('tmdb_lang') || 'ru';
            const url = Lampa.TMDB.api(
                `${category.url}&api_key=${Lampa.TMDB.key()}&language=${lang}&page=1`
            );

            network.silent(url, (response) => {
                const results = ((response && response.results) || [])
                    .filter((card) => card.poster_path);

                results.forEach((card) => {
                    card.source = 'tmdb';
                    card.method = category.method; // фильм или сериал
                });

                done(results, (response && response.total_pages) || 1);
            }, () => done([], 1), false, {
                timeout: TIMEOUT_MS,
                cache: { life: CACHE_MINUTES }
            });
        }

        // Чередует списки: фильм, сериал, фильм, сериал...
        function interleave(first, second) {
            const result = [];

            for (let i = 0; i < Math.max(first.length, second.length); i++) {
                if (first[i]) result.push(first[i]);
                if (second[i]) result.push(second[i]);
            }

            return result;
        }

        // Что сейчас смотрят пользователи Lampa (сервис CUB), только на русском языке оригинала
        function loadFromLampa(type, done) {
            const pages = [];
            let left = CUB_PAGES;

            const collect = () => {
                if (--left) return;

                const seen = {};
                done([].concat(...pages).filter((card) => {
                    if (card.original_language !== 'ru' || !card.poster_path || seen[card.id]) return false;

                    seen[card.id] = true;
                    card.source = 'tmdb';
                    card.method = type;
                    return true;
                }));
            };

            for (let page = 1; page <= CUB_PAGES; page++) {
                const url = `${Lampa.Utils.protocol()}tmdb.${Lampa.Manifest.cub_domain}/`
                    + `?cat=${type}&sort=now_playing&page=${page}`;

                network.silent(url, (response) => {
                    pages[page - 1] = (response && response.results) || [];
                    collect();
                }, collect, false, {
                    timeout: TIMEOUT_MS,
                    cache: { life: CACHE_MINUTES }
                });
            }
        }

        function loadRow(category, done) {
            const finish = (results, totalPages) => {
                if (!results.length) return done(null);

                done({
                    title: category.title,
                    url: category.url,
                    source: 'tmdb',
                    total_pages: totalPages,
                    results
                });
            };

            if (category.cub) {
                let fromLampa, fromTmdb, totalPages;

                const merge = () => {
                    if (!fromLampa || !fromTmdb) return; // ждём оба ответа

                    const seen = {};
                    const results = fromLampa.concat(fromTmdb).filter((card) => {
                        if (seen[card.id]) return false;
                        seen[card.id] = true;
                        return true;
                    });

                    finish(results.slice(0, ROW_SIZE), totalPages);
                };

                loadFromLampa(category.cub, (results) => {
                    fromLampa = results;
                    merge();
                });

                return loadCards(category, (results, pages) => {
                    fromTmdb = results;
                    totalPages = pages; // «Ещё» открывает подборку TMDB
                    merge();
                });
            }

            if (!category.mix) return loadCards(category, finish);

            const lists = [];
            let left = category.mix.length;

            category.mix.forEach((part, index) => {
                loadCards(part, (results) => {
                    lists[index] = results;

                    // у смешанного ряда нет общей страницы «Ещё», поэтому страница одна
                    if (!--left) finish(interleave(lists[0], lists[1]), 1);
                });
            });
        }

        // Очередная порция рядов, порядок как в списке
        function loadPortion(done, collected = []) {
            const portion = queue.splice(0, ROWS_PER_PORTION);
            if (!portion.length) return done(collected);

            const rows = [];
            let left = portion.length;

            portion.forEach((category, index) => {
                loadRow(category, (row) => {
                    rows[index] = row;
                    if (--left) return;

                    const result = collected.concat(rows.filter(Boolean));

                    if (result.length < MIN_ROWS_ON_SCREEN && queue.length) loadPortion(done, result);
                    else done(result);
                });
            });
        }

        screen.use({
            onCreate: function () {
                queue = getCategories();

                loadPortion((rows) => {
                    if (rows.length) this.build(rows);
                    else this.empty();
                });
            },

            onNext: function (resolve, reject) {
                loadPortion((rows) => {
                    if (rows.length) resolve(rows);
                    else reject();
                });
            },

            onInstance: function (line, row) {
                line.use({
                    onMore: () => {
                        Lampa.Activity.push({
                            url: row.url, // фильтры должны быть прямо в url
                            title: row.title,
                            component: 'category_full',
                            source: 'tmdb',
                            page: 1
                        });
                    },

                    onInstance: (card, data) => {
                        card.use({
                            // постер появился на экране — запрашиваем рейтинг
                            onVisible: () => {
                                ratings.get(data, data.method, (entry) => showRating(card, entry));
                            },
                            onEnter: () => {
                                Lampa.Activity.push({
                                    url: '',
                                    component: 'full',
                                    id: data.id,
                                    method: data.method,
                                    card: data,
                                    source: 'tmdb'
                                });
                            },
                            onFocus: () => {
                                Lampa.Background.change(Lampa.Utils.cardImgBackground(data));
                            }
                        });
                    }
                });
            },

            onDestroy: function () {
                network.clear();
                ratings.destroy();
                queue = [];
            }
        });

        return screen;
    }

    /* ---------- Запуск ---------- */

    function startPlugin() {
        if (window[PLUGIN_NAME]) return;
        window[PLUGIN_NAME] = true;

        if (!Lampa.Maker) {
            Lampa.Noty.show(`${MENU_TITLE}: обновите Lampa, эта версия слишком старая для плагина`);
            return;
        }

        console.log(PLUGIN_NAME, 'version', VERSION);

        Lampa.Component.add(PLUGIN_NAME, RusContentComponent);
        addSettings();

        Lampa.Menu.addButton(ICON, MENU_TITLE, () => {
            Lampa.Activity.push({
                url: '',
                title: MENU_TITLE,
                component: PLUGIN_NAME,
                page: 1
            });
        });
    }

    if (window.appready) {
        startPlugin();
    } else {
        Lampa.Listener.follow('app', (e) => {
            if (e.type === 'ready') startPlugin();
        });
    }
})();
