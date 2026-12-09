"""Publish accumulated backend changes between two successful Pages releases."""
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path


def changes(base):
    paths = subprocess.check_output(
        ['git', 'diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--', 'supabase/']
    ).decode().split('\0')
    migrations, functions = set(), set()
    for path in map(Path, filter(None, paths)):
        if path.parts[:2] == ('supabase', 'migrations'):
            if not re.fullmatch(r'\d+_[a-z0-9_]+\.sql', path.name) or not path.is_file():
                raise ValueError(f'Invalid or removed migration: {path}')
            if subprocess.run(['git', 'cat-file', '-e', f'{base}:{path}'],
                              stderr=subprocess.DEVNULL).returncode == 0:
                raise ValueError(f'Add a new migration instead of editing {path}')
            migrations.add(path)
        if path.parts[:2] == ('supabase', 'functions'):
            functions.add(path.parts[2])
    return sorted(migrations), sorted(functions)


def migrate(path, project):
    sql = path.read_text()
    transaction = re.fullmatch(r'\s*begin;(.*)commit;\s*', sql, re.I | re.S)
    if not transaction:
        raise ValueError(f'Expected a transactional migration: {path}')
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    def query(statement):
        request = urllib.request.Request(
            f'https://api.supabase.com/v1/projects/{project}/database/query',
            data=json.dumps({'query': statement}).encode(),
            headers={'Authorization': 'Bearer ' + os.environ['SUPABASE_ACCESS_TOKEN'],
                     'Content-Type': 'application/json'})
        with urllib.request.urlopen(request, timeout=90) as result:
            return json.load(result)
    receipt = query(f"select digest from bytovka.release_migrations where name='{path.name}'")
    if receipt:
        if receipt[0]['digest'] != digest:
            raise ValueError(f'Migration checksum changed: {path}')
        return
    query("begin;" + transaction[1] +
          f"insert into bytovka.release_migrations(name,digest) values('{path.name}','{digest}'); commit;")


def release(base):
    migrations, functions = changes(base)
    if not migrations and not functions:
        print('No pending backend changes.')
        return
    if not os.environ.get('SUPABASE_ACCESS_TOKEN'):
        raise SystemExit('Set the repository secret SUPABASE_ACCESS_TOKEN before deploying backend changes.')
    config = Path('src/publicConfig.ts').read_text()
    project = re.search(r'https://([a-z0-9]+)\.supabase\.co', config)[1]
    for path in migrations:
        migrate(path, project)
    for name in functions:
        source = Path('supabase/functions') / name / 'index.ts'
        if not source.is_file():
            raise SystemExit(f'Function removal requires an explicit retirement: {name}')
        if name == 'egress-check':
            from uuid import UUID
            operator = str(UUID(os.environ['EGRESS_OPERATOR_ID']))
            text = source.read_text()
            if text.count('__TEST_USER__') != 1:
                raise ValueError('Expected the diagnostic operator placeholder')
            source.write_text(text.replace('__TEST_USER__', operator))
        command = ['supabase', 'functions', 'deploy', name, '--project-ref', project]
        if name == 'household-reminders':
            command.append('--no-verify-jwt')
        subprocess.run(command, check=True)


if __name__ == '__main__':
    release(sys.argv[1])
