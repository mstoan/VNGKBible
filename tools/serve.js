/**
* Serves the ./app/ folder to this computer only and opens it in the browser.
*
* Browsers refuse to load content/texts/texts.json (and every other text file)
* when index.html is opened straight from disk, so the app needs an http address.
*
* Usage: node tools/serve.js [--no-open] [--port=8765]
*/

var fs = require('fs'),
	http = require('http'),
	path = require('path'),
	exec = require('child_process').exec,
	argv = require('minimist')(process.argv.slice(2));

var
	root = path.resolve(__dirname, '..', 'app'),
	host = '127.0.0.1',
	// keep the port the same between runs: the browser stores the app's settings per address
	port = parseInt(argv['port'], 10) || 8765,
	openBrowser = argv['open'] !== false,
	idPath = '/__vngkbible',
	url = 'http://localhost:' + port + '/index.html',
	mimeTypes = {
		'.html': 'text/html; charset=utf-8',
		'.js': 'text/javascript; charset=utf-8',
		'.css': 'text/css; charset=utf-8',
		'.json': 'application/json; charset=utf-8',
		'.txt': 'text/plain; charset=utf-8',
		'.svg': 'image/svg+xml',
		'.png': 'image/png',
		'.jpg': 'image/jpeg',
		'.jpeg': 'image/jpeg',
		'.gif': 'image/gif',
		'.ico': 'image/x-icon',
		'.woff': 'font/woff',
		'.woff2': 'font/woff2',
		'.ttf': 'font/ttf',
		'.eot': 'application/vnd.ms-fontobject',
		'.mp3': 'audio/mpeg',
		'.mp4': 'video/mp4'
	};

function openApp() {
	if (!openBrowser) {
		return;
	}
	if (process.platform === 'win32') {
		exec('start "" "' + url + '"');
	} else {
		exec((process.platform === 'darwin' ? 'open' : 'xdg-open') + ' "' + url + '"');
	}
}

function fail(response, status, message) {
	response.writeHead(status, {'Content-Type': 'text/plain; charset=utf-8'});
	response.end(message);
}

var server = http.createServer(function(request, response) {
	var urlPath;

	try {
		urlPath = decodeURIComponent(request.url.split('?')[0]);
	} catch (e) {
		return fail(response, 400, 'Bad address');
	}

	// lets a second launch recognise that this app is already being served
	if (urlPath === idPath) {
		response.writeHead(200, {'Content-Type': 'text/plain; charset=utf-8'});
		return response.end(root);
	}

	var filePath = path.join(root, urlPath);

	if (filePath !== root && filePath.indexOf(root + path.sep) !== 0) {
		return fail(response, 403, 'Not allowed');
	}

	fs.stat(filePath, function(error, stats) {
		if (!error && stats.isDirectory()) {
			// relative links only work when a folder address ends with a slash
			if (urlPath.charAt(urlPath.length - 1) !== '/') {
				response.writeHead(302, {'Location': encodeURI(urlPath) + '/'});
				return response.end();
			}
			filePath = path.join(filePath, 'index.html');
		}

		var stream = fs.createReadStream(filePath);

		stream.on('open', function() {
			response.writeHead(200, {
				'Content-Type': mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
				// always show the latest text after a rebuild
				'Cache-Control': 'no-store'
			});
			stream.pipe(response);
		});
		stream.on('error', function() {
			if (response.headersSent) {
				return response.destroy();
			}
			fail(response, 404, 'Not found: ' + urlPath);
		});
	});
});

server.on('error', function(error) {
	if (error.code !== 'EADDRINUSE') {
		console.error('Cannot start:', error.message);
		process.exit(1);
	}

	function portTaken() {
		console.error('Port ' + port + ' is used by another program. Close it, or run: node tools/serve.js --port=8766');
		process.exit(1);
	}

	http.get({host: host, port: port, path: idPath, timeout: 3000}, function(response) {
		var body = '';
		response.on('data', function(chunk) { body += chunk; });
		response.on('end', function() {
			if (body !== root) {
				return portTaken();
			}
			console.log('The app is already running at ' + url);
			openApp();
		});
	}).on('timeout', portTaken).on('error', portTaken);
});

server.listen(port, host, function() {
	console.log('The app is running at ' + url);
	console.log('Keep this window open while you use it. Close it to stop.');
	openApp();
});
