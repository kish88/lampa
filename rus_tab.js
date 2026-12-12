(function () {
    'use strict';

    var PLUGIN_NAME = 'rus_custom_tab';
    var MENU_TITLE = 'Русское';

    // Автоматически определяем текущий год и дату (YYYY-MM-DD) для отсечки анонсов
    var now = new Date();
    var CURRENT_YEAR = now.getFullYear();
    var TODAY_STR = now.toISOString().split('T')[0];

    // Исключаемые жанры ТВ: 10763 (Новости), 10767 (Ток-шоу), 10764 (Реалити-шоу)
    var EXCLUDE_TV_GENRES = '10763,10767,10764';

    // Конфигурация рядов во вкладке
    var CATEGORIES = [
        {
            title: 'Новинки ' + CURRENT_YEAR + ' (фильмы)',
            url: 'discover/movie',
            params: {
                with_origin_country: 'RU',
                primary_release_year: CURRENT_YEAR,
                'primary_release_date.lte': TODAY_STR,
                sort_by: 'popularity.desc'
            }
        },
        {
            title: 'Новинки ' + CURRENT_YEAR + ' (сериалы)',
            url: 'discover/tv',
            params: {
                with_origin_country: 'RU',
                first_air_date_year: CURRENT_YEAR,
                'first_air_date.lte': TODAY_STR,
                without_genres: EXCLUDE_TV_GENRES,
                sort_by: 'popularity.desc'
            }
        },
        {
            title: 'Популярные российские сериалы',
            url: 'discover/tv',
            params: {
                with_origin_country: 'RU',
                without_genres: EXCLUDE_TV_GENRES,
                sort_by: 'popularity.desc'
            }
        },
        {
            title: 'Топ фильмов по рейтингу',
            url: 'discover/movie',
            params: {
                with_origin_country: 'RU',
                'vote_count.gte': 20,
                sort_by: 'vote_average.desc'
            }
        },
        {
            title: 'Российские мультфильмы',
            url: 'discover/movie',
            params: {
                with_origin_country: 'RU',
                with_genres: '16',
                sort_by: 'popularity.desc'
            }
        }
    ];

    function RusContentComponent(object) {
        var scroll = new Lampa.Scroll({
            mask: true,
            over: true,
            step: 250
        });

        var items = [];
        var html = $('<div></div>');
        var active = 0;

        this.create = function () {
            var _this = this;
            this.activity.loader(true);

            // Запускаем запросы по всем категориям из списка
            var requests = CATEGORIES.map(function (cat) {
                return new Promise(function (resolve) {
                    var queryParams = Object.assign({ page: 1 }, cat.params);

                    Lampa.Api.sources.tmdb.get(cat.url, queryParams, function (res) {
                        resolve({
                            category: cat,
                            results: (res && res.results) ? res.results : []
                        });
                    }, function () {
                        resolve({
                            category: cat,
                            results: []
                        });
                    });
                });
            });

            Promise.all(requests).then(function (responses) {
                _this.activity.loader(false);

                responses.forEach(function (itemData) {
                    if (itemData.results && itemData.results.length) {
                        _this.append({
                            title: itemData.category.title,
                            results: itemData.results,
                            url: itemData.category.url,
                            params: itemData.category.params
                        });
                    }
                });

                if (!items.length) {
                    var empty = new Lampa.Empty();
                    html.append(empty.render());
                    _this.start = empty.start;
                }

                Lampa.Controller.enable('content');
            });

            return this.render();
        };

        this.append = function (element) {
            var item = new Lampa.InteractionLine(element, {
                url: element.url,
                card_events: {
                    onMenu: function () {},
                    onEnter: function (card, data) {
                        Lampa.Activity.push({
                            url: '',
                            component: 'full',
                            id: data.id,
                            method: element.url.indexOf('tv') !== -1 ? 'tv' : 'movie',
                            card: data,
                            source: 'tmdb'
                        });
                    }
                }
            });

            item.create();
            item.onDown = this.down.bind(this);
            item.onUp = this.up.bind(this);
            item.onBack = this.back.bind(this);

            // Передача всех параметров фильтрации при открытии полного списка ("Ещё")
            item.onMore = function () {
                Lampa.Activity.push({
                    url: element.url,
                    title: element.title,
                    component: 'category_full',
                    page: 2,
                    genres: '',
                    source: 'tmdb',
                    params: element.params
                });
            };

            scroll.append(item.render());
            items.push(item);
        };

        this.down = function () {
            active++;
            active = Math.min(active, items.length - 1);
            items[active].toggle();
            scroll.update(items[active].render());
        };

        this.up = function () {
            active--;
            if (active < 0) {
                active = 0;
                Lampa.Controller.toggle('head');
            } else {
                items[active].toggle();
                scroll.update(items[active].render());
            }
        };

        this.back = function () {
            Lampa.Activity.backward();
        };

        this.start = function () {
            var _this = this;
            Lampa.Controller.add('content', {
                toggle: function () {
                    if (items.length) {
                        items[active].toggle();
                    }
                },
                left: function () {
                    if (window.innerWidth > 585) Lampa.Controller.toggle('menu');
                },
                up: function () {
                    if (active === 0) Lampa.Controller.toggle('head');
                    else _this.up();
                },
                down: function () {
                    _this.down();
                },
                back: function () {
                    _this.back();
                }
            });

            Lampa.Controller.toggle('content');
        };

        this.pause = function () {};
        this.stop = function () {};

        this.render = function () {
            html.append(scroll.render());
            return html;
        };

        this.destroy = function () {
            scroll.destroy();
            for (var i = 0; i < items.length; i++) {
                items[i].destroy();
            }
            html.remove();
            items = [];
        };
    }

    function startPlugin() {
        if (window[PLUGIN_NAME]) return;
        window[PLUGIN_NAME] = true;

        Lampa.Component.add(PLUGIN_NAME, RusContentComponent);

        var menuItem = $(
            '<li class="menu__item selector" data-action="' + PLUGIN_NAME + '">' +
                '<div class="menu__ico">' +
                    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
                        '<rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>' +
                        '<line x1="8" y1="21" x2="16" y2="21"></line>' +
                        '<line x1="12" y1="17" x2="12" y2="21"></line>' +
                    '</svg>' +
                '</div>' +
                '<div class="menu__text">' + MENU_TITLE + '</div>' +
            '</li>'
        );

        menuItem.on('hover:enter', function () {
            Lampa.Activity.push({
                url: '',
                title: MENU_TITLE,
                component: PLUGIN_NAME,
                page: 1
            });
        });

        $('.menu .menu__list').eq(0).append(menuItem);
    }

    if (window.appready) {
        startPlugin();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') startPlugin();
        });
    }
})();
