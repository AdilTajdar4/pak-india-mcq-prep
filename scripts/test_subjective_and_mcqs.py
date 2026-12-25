"""Offline regression tests for the published pages and Gemini import pipeline."""
from html.parser import HTMLParser
import json
from unittest.mock import Mock

import pytest

import expand_verified_mcqs as mcq


class Page(HTMLParser):
    def __init__(self, filename):
        super().__init__()
        self.ids = {}
        self.links = []
        self.scripts = []
        self.feed((mcq.ROOT / filename).read_text())
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs:
            assert attrs['id'] not in self.ids
            self.ids[attrs['id']] = (tag, attrs)
        if tag == 'a':
            self.links.append(attrs.get('href'))
        if tag == 'script':
            self.scripts.append(attrs.get('src'))


def test_subjective_page():
    page = Page('subjective.html')
    assert './subjective.js' in page.scripts
    assert (mcq.ROOT / 'subjective.js').is_file()
    for name, tag in [('exam-mode', 'select'), ('answer', 'textarea'),
                      ('grade-answer', 'button'), ('report', 'section')]:
        assert page.ids[name][0] == tag
    for name in ['camera', 'upload']:
        assert page.ids[name][1]['type'] == 'file'
    assert {'topic', 'passage', 'tab-typed', 'tab-photo', 'ocr-status'} <= page.ids.keys()


def test_home_link():
    assert './subjective.html' in Page('index.html').links


def test_portal_schema():
    data = mcq.ROOT / 'data'
    catalog = json.loads((data / 'catalog.json').read_text())
    assert mcq.SUBJECTS.keys() <= catalog.keys()
    for sid, (_, total, parts) in catalog.items():
        assert total == sum(size for _, size in parts), sid
        for filename, size in parts:
            rows = json.loads((data / 'subjects' / filename).read_text())
            assert len(rows) == size
            for question, options, index in rows:
                assert isinstance(question, str) and question
                assert isinstance(options, list) and len(options) == 4
                assert all(isinstance(s, str) and s for s in options)
                assert type(index) is int and 0 <= index < 4


OPTIONS = ['Lahore', 'Karachi', 'Islamabad', 'Quetta']
ROW = ['What is the capital of Pakistan?', OPTIONS, 2]
REVIEW = dict(id=0, verified=True, certain=True, answer='Islamabad',
              evidence='Islamabad is the federal capital of Pakistan.')


@pytest.mark.parametrize('bad', [
    None, {}, [], ['', OPTIONS, 0], ['Q', OPTIONS[:3], 0],
    ['Q', ['A', 'a.', 'B', 'C'], 1], ['Q', OPTIONS, True],
    ['Q', OPTIONS, -1], ['Q', OPTIONS, 4], ['Q', OPTIONS, '2'],
    ['Q Answer: Islamabad', OPTIONS, 2],
])
def test_invalid_schema(bad):
    assert not mcq.valid(bad)


def test_blind_review_and_dedup():
    duplicate = ['WHAT is the capital   of Pakistan!', OPTIONS, 2]
    ask = Mock(side_effect=[[ROW, duplicate], [REVIEW]])
    assert mcq.verified_batch('Pakistan Affairs', 3, set(), ask) == [ROW]
    prompt = ask.call_args.args[0]
    assert json.loads(prompt.split('Input: ')[-1]) == [[0, ROW[0], OPTIONS]]
    seen = {mcq.normalize(ROW[0])}
    ask = Mock(return_value=[duplicate])
    assert mcq.verified_batch('Other', 1, seen, ask) == []
    ask.assert_called_once()


@pytest.mark.parametrize('change', [
    dict(answer='Lahore'), dict(certain=False), dict(verified='true'),
    dict(verified=False), dict(id=1), dict(id=False), dict(evidence=''),
    dict(evidence='Probably Islamabad'), dict(answer=None),
])
def test_qa_rejects(change):
    ask = Mock(side_effect=[[ROW], [{**REVIEW, **change}]])
    assert mcq.verified_batch('Pakistan Affairs', 1, set(), ask) == []


@pytest.mark.parametrize('reviews', [[], [None], [REVIEW, REVIEW], [{}]])
def test_malformed_reviews(reviews):
    assert not mcq.verified_batch('Pakistan Affairs', 1, set(), Mock(side_effect=[[ROW], reviews]))


def test_save_batch(tmp_path):
    banks = tmp_path / 'subjects'
    banks.mkdir()
    catalog = {'pakistan-affairs': ['Pakistan Affairs', 1, [['original.json', 1]]]}
    mcq.save(tmp_path, catalog, 'pakistan-affairs', [ROW])
    _, total, parts = json.loads((tmp_path / 'catalog.json').read_text())['pakistan-affairs']
    assert total == 2 and parts[0] == ['original.json', 1]
    assert parts[1][1] == 1
    assert json.loads((banks / parts[1][0]).read_text()) == [ROW]


def test_key_is_private(tmp_path, capsys):
    path = tmp_path / '.env'
    path.write_text('OTHER=ignored\nexport GEMINI_API_KEY="dummy" # test\n')
    assert mcq.api_key(path) == 'dummy'
    assert capsys.readouterr() == ('', '')
