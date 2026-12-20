import json

import pytest

import main  # initialize routes
import classification_api
import study_text


def test_preparation_preserves_the_complete_wording_and_uses_deepseek(monkeypatch):
    source = {'website': 'Angebot\r\nCafé ☕.  Café ☕.\n<Original>  ', 'wikidata': '{"name":"Café ☕"}'}
    models = []

    def primary(connection, user, model, prompt, content, *, clue):
        models.append(model)
        assert clue
        assert {k: ''.join(v.values()) for k, v in json.loads(content[0]['text']).items()} == source
        return None, '{"website": "Zusammenfassung"}'

    def fallback(connection, model, prompt, content, *, clue, commit):
        models.append(model)
        assert clue and not commit
        assert {k: ''.join(v.values()) for k, v in json.loads(content[0]['text']).items()} == source
        return None, json.dumps({
            'website': [{'kind': 'heading', 'end': 1}, {'kind': 'paragraph', 'end': 4}],
            'wikidata': [{'kind': 'paragraph', 'end': 1}],
        })

    monkeypatch.setattr(classification_api, 'model_call', primary)
    monkeypatch.setattr(study_text, 'deepseek_model', lambda: 'uni-mainz/deepseek')
    monkeypatch.setattr(study_text, 'chat_call', fallback)
    parts = study_text.fragments(source)
    preparation = study_text.prepare(None, 'gpt-5-mini', parts)
    blocks = study_text.source_blocks(parts, preparation['layout'])
    assert models == ['gpt-5-mini', 'uni-mainz/deepseek'] and preparation['fallback']
    assert blocks['website'][0] == {'kind': 'heading', 'text': 'Angebot\r\n'}
    assert {k: ''.join(block['text'] for block in v) for k, v in blocks.items()} == source


@pytest.mark.parametrize('plan', [
    {},
    {'website': [{'kind': 'paragraph', 'end': 1}]},
    {'website': [{'kind': 'paragraph', 'end': 2}, {'kind': 'heading', 'end': 1}]},
    {'website': [{'kind': 'invented', 'end': 2}]},
])
def test_invalid_layouts_cannot_reach_the_ui(plan):
    with pytest.raises(ValueError):
        study_text.source_blocks({'website': ['One. ', 'Two.']}, plan)


def test_website_cleanup_keeps_prose_and_handles_cached_layouts():
    text = 'Zum Inhalt springen Menü Home LinkedIn Wir beraten zu LinkedIn und Datenschutz. Impressum Datenschutz'
    plan = {'kind': 'paragraph', 'end': 1}
    sources = study_text.source_blocks({'website': [text], 'wikipedia': [text]}, {'website': [plan], 'wikipedia': [plan]})
    assert sources['website'][0]['text'] == 'Wir beraten zu LinkedIn und Datenschutz.'
    assert sources['wikipedia'][0]['text'] == text
    assert study_text.clean_website('Anmelden | Teilen Unser Betrieb', ['Anmelden | Teilen']) == 'Unser Betrieb'
    assert study_text.clean_website('Wir bauen Häuser.', ['Wir bauen Häuser.']) == 'Wir bauen Häuser.'
    assert study_text.clean_website('Hof Hof', ['Hof', 'erfunden', None]) == 'Hof Hof'
