/*
Visit counter: a button in the header that opens the same numbers as the counter on the
KT-Congu site, for the admin only. server/counter.php does the counting and checks the password.
*/
var VisitCounterButton = function(node) {

	var url = sofia.config.visitCounterUrl;

	if (!url || !sofia.config.enableOnlineSources) {
		return;
	}

	var
		body = $(document.body),
		win = $(window),
		container = $('.windows-container'),

		countedKey = 'visit-counted',
		passwordKey = 'visit-password',
		// opening the app on your own computer is not a visit
		isLocal = window.location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname),
		// always listed first, in this order
		firstCountries = ['VN', 'US'],

		button = $('<button id="main-visits-button" type="button">&#128065;<span class="visits-count"></span></button>')
					.appendTo(node)
					.on('click', buttonClick),

		modalOverlay = $('<div class="modal-overlay"></div>')
							.appendTo( body )
							.hide(),
		visitsWindow = new MovableWindow(500, 400, i18n.t('menu.visits.title'), 'visits-window');

	visitsWindow.title.addClass('i18n').attr('data-i18n', '[html]menu.visits.title');

	modalOverlay.on('click', hide);
	visitsWindow.closeButton.on('click', hide);

	visitsWindow.body.on('click', '.visits-ranges button', function() {
		showRange($(this).attr('data-range'));
	});

	visitsWindow.body.on('submit', '.visits-login', function(e) {
		e.preventDefault();
		login($(this).find('input').val());
	});

	visitsWindow.body.on('click', '.visits-logout', logout);

	var stats = null,
		// kept until the browser tab is closed
		password = getStored(passwordKey) || '';

	if (password !== '') {
		// fills in the numbers on the button; the admin's own visits are not counted
		loadStats();
	} else {
		countVisit();
	}

	function getStored(key) {
		try {
			return sessionStorage.getItem(key);
		} catch (e) {
			return null;
		}
	}

	function store(key, value) {
		try {
			sessionStorage.setItem(key, value);
		} catch (e) {}
	}

	function t(key) {
		return i18n.t('menu.visits.' + key);
	}

	function escapeHtml(text) {
		return $('<div/>').text(text).html();
	}

	function send(data) {
		return $.ajax({
			url: url,
			type: 'POST',
			// plain text needs no extra permission request from the browser before each call
			contentType: 'text/plain; charset=utf-8',
			data: JSON.stringify(data),
			dataType: 'json'
		});
	}

	// one visit per browser tab, however often the page is reloaded
	function countVisit() {
		var timeZone = '';

		if (isLocal || getStored(countedKey) !== null) {
			return;
		}
		store(countedKey, '1');

		try {
			timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
		} catch (e) {}

		send({action: 'hit', tz: timeZone});
	}

	function login(value) {
		password = value;
		showLoading();
		loadStats();
	}

	function logout() {
		password = '';
		stats = null;
		store(passwordKey, '');
		button.removeAttr('title').find('.visits-count').text('');
		showLogin();
	}

	function loadStats() {
		send({action: 'stats', password: password})
			.done(function(data) {
				stats = data;
				store(passwordKey, password);
				showStats();
			})
			.fail(function(xhr) {
				if (xhr.status === 403) {
					logout();
					visitsWindow.body.find('.visits-error').text(t('wrongpassword'));
				} else {
					showError();
				}
			})
			.always(function() {
				visitsWindow.body.removeClass('loading-indicator');
			});
	}

	function showLoading() {
		visitsWindow.body.empty().addClass('loading-indicator');
	}

	function showLogin() {
		visitsWindow.body.html(
			'<div class="visits-content">' +
				'<form class="visits-login">' +
					'<label for="visits-password">' + t('password') + '</label>' +
					'<input id="visits-password" type="password" autocomplete="current-password" />' +
					'<button type="submit">' + t('login') + '</button>' +
					'<div class="visits-error" role="alert"></div>' +
				'</form>' +
			'</div>'
		);
		visitsWindow.body.find('input').focus();
	}

	function showCount(today, total) {
		button
			.attr('title', t('today') + ': ' + today + ' · ' + t('total') + ': ' + total)
			.find('.visits-count')
				.text(' ' + today + ' · ' + total);
	}

	function buttonClick() {
		if (visitsWindow.container.is(':visible')) {
			hide();
		} else {
			show();
		}
	}

	function hide() {
		visitsWindow.hide();
		modalOverlay.hide();
		container.removeClass('blur');
	}

	function show() {
		container.addClass('blur');

		visitsWindow
			.size( Math.min(520, win.width() - 20), Math.min(600, win.height() - 60) )
			.show()
			.center();

		modalOverlay
			.width( win.width() )
			.height( win.height() )
			.show();

		if (password === '') {
			showLogin();
		} else {
			showLoading();
			loadStats();
		}
	}

	function showError() {
		visitsWindow.body.html('<div class="visits-content"><p>' + t('error') + '</p></div>');
	}

	// the date (yyyy-mm-dd) a number of days before today, by the server's calendar
	function dateBefore(days) {
		return new Date(new Date(stats.today + 'T00:00:00Z').getTime() - days * 86400000).toISOString().substring(0, 10);
	}

	function sumDays(count) {
		var from = dateBefore(count - 1),
			sum = {v: 0, u: 0, r: {}};

		$.each(stats.days, function(date, day) {
			if (date < from || date > stats.today) {
				return;
			}
			sum.v += day.v;
			sum.u += day.u;
			$.each(day.r || {}, function(key, region) {
				var total = sum.r[key] || (sum.r[key] = {v: 0, u: 0});
				total.v += region.v;
				total.u += region.u;
			});
		});

		return sum;
	}

	function showStats() {
		var days = [],
			html = '';

		for (var i=0; i<30; i++) {
			var date = dateBefore(i);
			if (stats.since && date < stats.since) {
				break;
			}
			days.push(row('', date, stats.days[date] || {v: 0, u: 0}));
		}

		html =
			'<div class="visits-tiles">' +
				tile('today', sumDays(1)) +
				tile('days7', sumDays(7)) +
				tile('days30', sumDays(30)) +
				tile('total', {v: stats.total}) +
			'</div>' +
			'<h4>' + t('wherefrom') + '</h4>' +
			'<div class="visits-ranges">' +
				rangeButton('1', 'today') +
				rangeButton('7', 'days7') +
				rangeButton('30', 'days30') +
				rangeButton('all', 'total') +
			'</div>' +
			'<div class="visits-regions"></div>' +
			'<p>' + (stats.regions_since ? t('regionsince') + ' ' + escapeHtml(stats.regions_since) + '. ' : '') + t('regionnote') + '</p>' +
			'<h4>' + t('date') + '</h4>' +
			(stats.total ? table('date', days) : '<p>' + t('none') + '</p>') +
			'<p>' + (stats.since ? t('since') + ' ' + escapeHtml(stats.since) + '. ' : '') + t('note') + '</p>' +
			'<button type="button" class="visits-logout">' + t('logout') + '</button>';

		visitsWindow.body.html('<div class="visits-content">' + html + '</div>');

		showRange('7');
		showCount(sumDays(1).v, stats.total);
	}

	function tile(label, count) {
		return '<div class="visits-tile"><div class="visits-tile-inner">' +
					'<b>' + count.v.toLocaleString() + '</b>' +
					'<span>' + t(label) + '</span>' +
					(typeof count.u != 'undefined' ? '<small>' + count.u.toLocaleString() + ' ' + t('visitors').toLowerCase() + '</small>' : '') +
				'</div></div>';
	}

	function rangeButton(range, label) {
		return '<button type="button" data-range="' + range + '">' + t(label) + '</button>';
	}

	function table(heading, rows) {
		return '<table class="visits-table">' +
					'<thead><tr><th>' + t(heading) + '</th><th>' + t('views') + '</th><th>' + t('visitors') + '</th></tr></thead>' +
					'<tbody>' + rows.join('') + '</tbody>' +
				'</table>';
	}

	function row(className, label, count) {
		return '<tr class="' + className + '"><td>' + escapeHtml(label) + '</td><td>' + count.v + '</td><td>' + count.u + '</td></tr>';
	}

	function showRange(range) {
		visitsWindow.body.find('.visits-ranges button').each(function() {
			$(this).toggleClass('selected', $(this).attr('data-range') === range);
		});
		visitsWindow.body.find('.visits-regions').html(
			regionTable(range === 'all' ? stats.regions : sumDays(parseInt(range, 10)).r)
		);
	}

	// one row per country with its total, and its provinces / states under it
	// keys from counter.php: "CC|Country|Region" (CC = country code, or LAN / TZ / empty)
	function regionTable(regions) {
		var countries = {},
			list = [],
			rows = [];

		$.each(regions || {}, function(key, count) {
			var parts = key.split('|'),
				code = parts[0],
				regionName = (code === 'TZ' ? parts[1] : parts[2]) || '',
				country = countries[code];

			if (!country) {
				country = countries[code] = {code: code, name: parts[1], v: 0, u: 0, regions: {}};
				list.push(country);
			}
			var region = country.regions[regionName] || (country.regions[regionName] = {name: regionName, v: 0, u: 0});

			country.v += count.v;
			country.u += count.u;
			region.v += count.v;
			region.u += count.u;
		});

		if (list.length === 0) {
			return '<p>' + t('regionnone') + '</p>';
		}

		list.sort(function(a, b) {
			return rank(a.code) - rank(b.code) || byCount(a, b);
		});

		$.each(list, function(i, country) {
			rows.push(row('visits-country', countryLabel(country), country));

			var subs = $.map(country.regions, function(region) { return region; }).sort(byCount);

			// nothing to add when no province is known
			if (country.code === 'LAN' || country.code === '' || (subs.length === 1 && subs[0].name === '')) {
				return;
			}
			$.each(subs, function(j, region) {
				rows.push(row('visits-region', region.name || t('noregion'), region));
			});
		});

		return table('region', rows);
	}

	function byCount(a, b) {
		return b.u - a.u || b.v - a.v;
	}

	function rank(code) {
		var first = $.inArray(code, firstCountries);

		return first > -1 ? first : code === 'LAN' ? 90 : code === 'TZ' ? 91 : code === '' ? 92 : 10;
	}

	function countryLabel(country) {
		if (country.code === 'LAN') {
			return t('local');
		}
		if (country.code === 'TZ') {
			return t('timezone');
		}
		if (country.code === '') {
			return t('unknown');
		}

		var name = country.name || country.code,
			flag = '';

		try {
			name = new Intl.DisplayNames([i18n.lng()], {type: 'region'}).of(country.code) || name;
		} catch (e) {}

		// flag emoji: the two letters of the country code as regional indicators
		if (/^[A-Z]{2}$/.test(country.code)) {
			flag = '\uD83C' + String.fromCharCode(0xDDA5 + country.code.charCodeAt(0)) +
				'\uD83C' + String.fromCharCode(0xDDA5 + country.code.charCodeAt(1)) + ' ';
		}

		return flag + name;
	}
};

sofia.menuComponents.push('VisitCounterButton');
