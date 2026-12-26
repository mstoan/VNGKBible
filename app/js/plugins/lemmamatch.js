sofia.config = $.extend(sofia.config, {

	enableLemmaMatchPlugin: true

});

var LemmaMatchPlugin = function(app) {

	if (!sofia.config.enableLemmaMatchPlugin) {
		return;
	}

	if (Detection.hasTouch) {

		// no hover on iPad/iPhone: a tap highlights the matching words. They stay highlighted
		// when the popup closes, so they can still be seen after switching to the other window
		$('.windows-main').on('click', function(e) {

			var l = $(e.target).closest('l');

			clearHighlight();

			if (l.length > 0) {
				highlightMatches(l);
			}
		});

	} else {

		$('.windows-main').on('mouseover','l', function(e) {
			highlightMatches($(this));
		}).on('mouseout','l', clearHighlight);
	}

	function clearHighlight() {
		$('.lemma-highlight').removeClass('lemma-highlight');
	}

	function highlightMatches(l) {
		//console.log('over');

		var s = l.attr('s');

		if (!s) {
			return;
		}

		var
			strongs = l.attr('s').replace('G','').replace('H',''),
			verse = l.closest('.verse, .v'),
			verseid = verse.attr('data-id'),
			bookid = (verseid) ? verseid.substring(0,2) : '';
			langPrefix = (bookid != '' && bible.OT_BOOKS.indexOf(bookid) > -1) ? 'H' : 'G';


		var strongParts = strongs.split(' ');

		for (var i=0, il=strongParts.length; i<il; i++) {
			var strong = strongParts[i];


			// ignore Greek article with second word
			if (strong == '3588' && il > 1) {
				continue;
			}


			if (strong == '3588')
			{
				if (verseid) {
					$('.' + verseid ).find('l[s="' + strong + '"],l[s="' + langPrefix + strong + '"]').addClass('lemma-highlight');
				} else {
					$('l[s="' + strong + '"],l[s="' + langPrefix + strong + '"]').addClass('lemma-highlight');
				}
			}
			else 
			{
				if (verseid) {
					$('.' + verseid ).find('l[s~="' + strong + '"],l[s~="' + langPrefix + strong + '"]').addClass('lemma-highlight');
				} else {
					$('l[s~="' + strong + '"],l[s~="' + langPrefix + strong + '"]').addClass('lemma-highlight');
				}
			}

		}

	}
};

sofia.plugins.push('LemmaMatchPlugin');
