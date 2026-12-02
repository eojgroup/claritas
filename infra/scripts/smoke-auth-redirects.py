#!/usr/bin/env python3
"""Exercise public auth routing without credentials, consent or token exchange.

Cookies/state stay in a temporary directory. Output contains status/hosts only.
"""
import json
import subprocess
import tempfile
import urllib.parse

APP = 'https://app.claritas.info'
BROKER = 'auth.claritas.info'


def request(url, folder, method='GET'):
    headers, cookies, body = (folder + '/' + name for name in ['headers', 'cookies', 'body'])
    result = subprocess.run(['curl', '-sS', '--max-time', '20', '-b', cookies, '-c', cookies,
                             '-X', method, '-D', headers, '-o', body, '-w', '%{http_code}', url],
                            capture_output=True, text=True, check=False)
    if result.returncode:
        raise RuntimeError('Authentication endpoint could not be reached')
    with open(headers) as stream:
        locations = [line.split(':', 1)[1].strip() for line in stream if line.lower().startswith('location:')]
    return int(result.stdout), locations[-1] if locations else None


def check(provider, mode):
    params = {} if mode == 'web' else {
        'redirect': 'claritas://auth/callback',
        'native_code_challenge': 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
        'native_code_challenge_method': 'S256',
    }
    url = APP + '/api/auth/' + provider + '/start?' + urllib.parse.urlencode(params)
    expected = 'appleid.apple.com' if provider == 'apple' else 'accounts.google.com'
    with tempfile.TemporaryDirectory() as folder:
        for step in range(8):
            status, target = request(url, folder)
            if status not in [302, 303, 307] or not target:
                raise RuntimeError(f'{provider}/{mode}: routing stopped at HTTP {status}')
            url = urllib.parse.urljoin(url, target)
            parsed = urllib.parse.urlparse(url)
            if parsed.hostname == expected:
                query = urllib.parse.parse_qs(parsed.query)
                if provider == 'apple':
                    assert query.get('redirect_uri') == ['https://auth.claritas.info/realms/claritas/broker/apple/endpoint']
                    assert {'openid', 'name', 'email'} <= set(' '.join(query.get('scope', [])).split())
                print(json.dumps({'provider': provider, 'mode': mode, 'destination_host': expected, 'redirects': step + 1, 'ok': True}))
                return
            if parsed.scheme != 'https' or parsed.hostname not in ['app.claritas.info', BROKER] or parsed.username or parsed.password:
                raise RuntimeError('Unexpected authentication redirect destination')
        raise RuntimeError('Authentication redirect limit exceeded')


def main():
    for provider in ['google', 'apple']:
        for mode in ['web', 'native']:
            check(provider, mode)
    with tempfile.TemporaryDirectory() as folder:
        for path in ['/api/auth/me/connections', '/api/auth/me/connections/apple/start']:
            status, _ = request(APP + path, folder, 'POST' if path.endswith('/start') else 'GET')
            assert status == 401, 'Connection management must require an authenticated app session'
        status, location = request(APP + '/api/auth/apple/callback?state=expired-smoke-fixture', folder)
        assert status == 303 and location and urllib.parse.urlparse(location).hostname == 'app.claritas.info'
        assert 'auth_error' in urllib.parse.parse_qs(urllib.parse.urlparse(location).query)
        print(json.dumps({'unauthenticated_connections_blocked': True, 'expired_callback_recoverable': True}))


if __name__ == '__main__':
    main()
