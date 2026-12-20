"""Create a synthetic study invitation in a disposable E2E database."""

import os
from pathlib import Path
from uuid import uuid4

import psycopg
from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb
from pwdlib import PasswordHash

from main import app


if __name__ == '__main__':
    database_url = os.environ['TEST_DATABASE_URL']
    if psycopg.conninfo.conninfo_to_dict(database_url).get('dbname') != 'wz_ci':
        raise SystemExit('E2E requires a disposable database named wz_ci.')
    os.environ.update(
        DATABASE_URL=database_url,
        APP_ORIGIN='http://127.0.0.1:5173',
        COOKIE_SECURE='false',
    )
    run_id = uuid4()
    username = f'e2e-{run_id.hex}'
    password = uuid4().hex
    with psycopg.connect(database_url) as connection:
        connection.execute(Path(__file__).with_name('schema.sql').read_text(encoding='utf-8'))
        user_id, = connection.execute(
            'INSERT INTO app_users(username, password_hash, is_admin) VALUES (%s, %s, true) RETURNING id',
            (username, PasswordHash.recommended().hash(password)),
        ).fetchone()
        connection.execute(
            "INSERT INTO classification_runs(id, user_id, name, model, prompt, sources) VALUES (%s, %s, 'E2E-Lauf', 'e2e', 'e2e', '{}')",
            (run_id, user_id),
        )
        connection.execute(
            'INSERT INTO classification_run_items(run_id, position, osm_type, osm_id, name, reference, snapshot, state, result) '
            "VALUES (%s, 0, 'way', 100, 'E2E-Beispielbetrieb', 'G', %s, 'done', %s)",
            (run_id, Jsonb({'texts': {'website': 'Home LinkedIn Wir verkaufen Waren im Einzelhandel. Impressum Datenschutz'}}),
             Jsonb({'prediction': {'category': 'G', 'explanation': 'Einzelhandel'}, 'confidence': 0.8})),
        )

        connection.execute(
            'INSERT INTO study_prepared_texts(run_id, position, preparation) VALUES (%s, 0, %s)',
            (run_id, Jsonb({'layout': {'website': [{'kind': 'heading', 'end': 2}]}, 'fallback': False})),
        )

    with TestClient(app, headers={'Origin': os.environ['APP_ORIGIN']}) as client:
        client.post('/api/auth/login', json={'username': username, 'password': password}).raise_for_status()
        case_set = client.post('/api/study/admin/case-sets', json={
            'name': 'E2E-Fallset', 'run_id': str(run_id), 'positions': [0], 'threshold': 0.9,
        }).raise_for_status().json()
        invite = client.post('/api/study/admin/invites', json={
            'case_set_id': case_set['id'], 'language': 'de',
        }).raise_for_status().json()
        print(invite['access_code'])
