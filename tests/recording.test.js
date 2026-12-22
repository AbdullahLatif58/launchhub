import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileRecording, normalizeRecording } from '../server/src/shared/recording.js';

const seed = readFileSync(new URL('../recordings/archive/source.uiv.txt', import.meta.url), 'utf8');
const semanticSteps = compiled => compiled.candidates.flatMap(candidate => candidate.steps.map(({ op, target, value, url, fieldId, originalAction, clickCount }) => ({ op, target, value, url, fieldId, originalAction, clickCount })));

test('seed keeps all 214 site commands and accounts for every source line', () => {
  const compiled = compileRecording(seed);
  assert.equal(compiled.source, seed);
  assert.equal(compiled.normalizedSource, seed);
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.audit.length, 261);
  assert.equal(compiled.actionCount, 214);
  assert.equal(compiled.statistics.demo, 11);
  assert.equal(compiled.statistics.comment, 32);
  assert.equal(compiled.statistics.auth, 7);
  assert.equal(compiled.candidates.reduce((sum, candidate) => sum + candidate.steps.length, 0), 214);
  const steps = compiled.candidates.flatMap(candidate => candidate.steps);
  assert.deepEqual(steps.map(step => step.line), Array.from({ length: 214 }, (_, i) => i + 48));
  assert.equal(new Set(steps.map(step => step.id)).size, 214);
  for (const step of steps) {
    assert.equal(step.original, seed.split('\n')[step.line - 1]);
    assert.equal(compiled.audit[step.line - 1].actionId, step.id);
  }
});

test('mixed recording yields two NXGN and three TinyLaunch attempts without merging retries', () => {
  const compiled = compileRecording(seed);
  assert.deepEqual(compiled.candidates.map(candidate => [candidate.id, candidate.lineStart, candidate.lineEnd, candidate.steps.length]), [
    ['nxgntools-com-1', 48, 105, 58],
    ['nxgntools-com-2', 106, 156, 51],
    ['tinylaunch-com-1', 157, 189, 33],
    ['tinylaunch-com-2', 190, 226, 37],
    ['tinylaunch-com-3', 227, 261, 35]
  ]);
  for (const candidate of compiled.candidates) {
    const expectedCount = candidate.origin.includes('nxgn') ? 5 : 6;
    assert.equal(candidate.steps.slice(0, expectedCount).filter(step => step.op === 'goto').length, expectedCount);
  }
});

test('client data binds only text and files while recorded choices stay fixed per step', () => {
  const compiled = compileRecording(seed);
  assert.equal(compiled.bindingVersion, 2);
  assert.deepEqual(compiled.candidates.map(candidate => candidate.fields.length), [9, 9, 6, 6, 6]);
  for (const candidate of compiled.candidates) {
    const fieldIds = new Set(candidate.fields.map(field => field.id));
    for (const step of candidate.steps.filter(step => ['fill', 'select', 'type', 'upload'].includes(step.op))) {
      if (step.fixedChoice) {
        assert.equal(step.fieldId, undefined);
        assert.equal(step.valueSource, 'recorded');
      } else {
        assert.ok(fieldIds.has(step.fieldId));
        assert.equal(step.valueSource, 'client');
      }
    }
    for (const field of candidate.fields) {
      assert.ok(!('default' in field));
      assert.ok(!('value' in field));
      assert.ok(field.required);
      assert.ok(['text', 'url', 'textarea', 'file'].includes(field.type));
    }
  }
  const tiny = compiled.candidates[2];
  const description = tiny.fields.find(field => field.type === 'textarea');
  assert.equal(description.lines.length, 2);
  assert.equal(new Set(tiny.steps.filter(step => step.target === description.target && step.op === 'fill').map(step => step.fieldId)).size, 1);
  assert.equal(description.recordedSamples.length, 2);
});

test('file inputs require files, and their preceding click actions are retained', () => {
  const compiled = compileRecording(seed);
  const steps = compiled.candidates.flatMap(candidate => candidate.steps);
  const uploads = steps.filter(step => step.op === 'upload');
  assert.equal(uploads.length, 10);
  for (const upload of uploads) {
    assert.match(upload.value, /^[a-z]:\\fakepath\\/i);
    assert.equal(steps[steps.indexOf(upload) - 1].op, 'click');
    assert.equal(steps[steps.indexOf(upload) - 1].target, upload.target);
  }
});

test('Google account positional selectors become explicit manual-auth steps', () => {
  const compiled = compileRecording(seed);
  const auth = compiled.candidates.flatMap(candidate => candidate.steps).filter(step => step.op === 'auth');
  assert.equal(auth.length, 7);
  assert.ok(auth.every(step => step.auth && step.originalAction === 'click' && step.target.includes('yDmH0d')));
  assert.ok(auth.every(step => compiled.audit[step.line - 1].status === 'auth'));
});

test('auth-entry annotations preserve original clicks and stop before product entry navigation', () => {
  const compiled = compileRecording(seed);
  assert.deepEqual(compiled.candidates.map(candidate => candidate.steps.filter(step => step.authEntry).map(step => step.line)), [
    [53, 54], [111, 112], [164], [197], [234]
  ]);
  const expectedAfter = [57, 115, 166, 199, 236];
  for (const [index, candidate] of compiled.candidates.entries()) {
    assert.equal(candidate.authBlocks.length, 1);
    const block = candidate.authBlocks[0];
    const after = candidate.steps.find(step => step.line === expectedAfter[index]);
    assert.equal(block.afterStepId, after.id);
    assert.equal(block.afterTarget, after.target);
    for (const step of candidate.steps.filter(step => step.authEntry)) {
      assert.equal(step.op, 'click');
      assert.equal(step.authAfterTarget, after.target);
      assert.equal(step.authBlockId, block.id);
      assert.equal(step.original, seed.split('\n')[step.line - 1]);
      assert.ok(!/^(?:linkText|link)=(?:Submit Product|Submit a tool|Launch tool)$/.test(step.target));
    }
  }
  const directreeSource = readFileSync(new URL('../recordings/archive/additional-sites.uiv.txt', import.meta.url), 'utf8');
  const directree = compileRecording(directreeSource).candidates[0];
  assert.deepEqual(directree.steps.filter(step => step.authEntry).map(step => step.line), [11, 12, 13]);
  assert.equal(directree.authBlocks[0].afterTarget, 'linkText=Submit a tool');
  assert.equal(directree.steps.find(step => step.line === 15).authEntry, undefined);
});

test('auth annotation never crosses data actions, navigation or unrelated semantic links', () => {
  const compiled = compileRecording([
    "uiv.goto('https://example.com/');",
    "uiv.page.click('linkText=Dashboard');",
    "uiv.page.click('id=login-button');",
    "uiv.page.click('xpath=//*[@id=\"yDmH0d\"]/div');",
    "uiv.page.fill('id=productName', 'Product');",
    "uiv.page.click('id=login-again');",
    "uiv.page.click('xpath=//*[@id=\"yDmH0d\"]/button');",
    "uiv.page.click('linkText=Launch tool');"
  ].join('\n'));
  assert.deepEqual(compiled.errors, []);
  const candidate = compiled.candidates[0];
  assert.deepEqual(candidate.steps.filter(step => step.authEntry).map(step => step.line), [3, 6]);
  assert.equal(candidate.steps[1].authEntry, undefined);
  assert.equal(candidate.steps[4].valueSource, 'client');
  assert.equal(candidate.steps[7].authEntry, undefined);
  assert.equal(candidate.authBlocks.length, 2);
});

test('latest chat formatting normalizes backticks, URLs, XPath escapes and triple-slash fakepaths', () => {
  const escaped = seed.split('\n').map(line => {
    let result = line.replace(/`/g, '\\`').replace(/https?:\/\/[^'"\s)]+/g, value => `[${value}](${value})`);
    result = result.replace(/\/\/\*/g, '//\\*').replace(/_/g, '\\_');
    result = result.replace(/\\\\fakepath\\\\/g, '\\\\\\fakepath\\\\\\');
    if (/^  /.test(result)) result = result.replace(/^  /, '&#x20; ');
    return result + '\\';
  }).join('\n');
  const compiled = compileRecording(escaped);
  assert.equal(compiled.source, escaped);
  assert.deepEqual(compiled.errors, []);
  assert.ok(compiled.adjustments.length > 200);
  assert.deepEqual(semanticSteps(compiled), semanticSteps(compileRecording(seed)));
});

test('actual older Markdown export normalizes all complete NXGN/Tiny commands and reports its damaged boundaries', () => {
  const markdown = readFileSync(new URL('./fixtures/older-truncated-chat-export.txt', import.meta.url), 'utf8');
  const compiled = compileRecording(markdown);
  assert.deepEqual(compiled.errors.map(error => error.line), [1, 359]);
  assert.equal(compiled.source, markdown);
  const completeSites = compileRecording(markdown.split('\n').slice(40, 254).join('\n'));
  assert.deepEqual(completeSites.errors, []);
  assert.equal(completeSites.actionCount, 214);
  assert.deepEqual(semanticSteps(completeSites), semanticSteps(compileRecording(seed)));
});

test('a normal second website needs no platform code or catalog entry', () => {
  const source = [
    "uiv.goto('https://new-directory.example/add');",
    "uiv.page.fill('id=productName', 'Recorded product');",
    "uiv.page.fill('name=description', 'Recorded description');",
    "uiv.page.selectOption('id=category', 'Developer Tools');",
    "uiv.page.click('id=submit');"
  ].join('\n');
  const compiled = compileRecording(source, { name: 'New directory' });
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.candidates.length, 1);
  const candidate = compiled.candidates[0];
  assert.equal(candidate.name, 'New directory');
  assert.equal(candidate.origin, 'https://new-directory.example');
  assert.deepEqual(candidate.fields.map(field => field.label), ['Product name', 'Description']);
  assert.deepEqual(candidate.steps.map(step => step.op), ['goto', 'fill', 'fill', 'select', 'click']);
  assert.equal(candidate.steps[3].value, 'Developer Tools');
  assert.equal(candidate.steps[3].fieldId, undefined);
  assert.equal(candidate.fields.some(field => /nxgnOptions/.test(field.label)), false);
});

test('unsupported JavaScript blocks import and is never executed', () => {
  globalThis.__recordingDidExecute = false;
  const compiled = compileRecording([
    "uiv.goto('https://example.com/');",
    'globalThis.__recordingDidExecute = true;',
    "uiv.page.fill('id=name', process.exit(1));",
    "uiv.page.click('id=next');"
  ].join('\n'));
  assert.equal(globalThis.__recordingDidExecute, false);
  assert.deepEqual(compiled.errors.map(error => error.line), [2, 3]);
  assert.deepEqual(compiled.audit.filter(item => item.status === 'blocked').map(item => item.line), [2, 3]);
  delete globalThis.__recordingDidExecute;
});

test('arbitrary code inserted into stock demo cannot be concealed as a demo', () => {
  const modified = seed.replace("const title = uiv.evaluate('return document.title');", "const title = dangerousCall();");
  const compiled = compileRecording(modified);
  assert.ok(compiled.errors.length > 0);
  assert.equal(compiled.audit[33].status, 'blocked');
  assert.equal(compiled.statistics.demo, undefined);
});

test('truncated commands have exact blocking line numbers', () => {
  const compiled = compileRecording("uiv.goto('https://example.com/');\nuiv.page.click('xpath=/html/body/main/d");
  assert.equal(compiled.errors.length, 1);
  assert.equal(compiled.errors[0].line, 2);
  assert.equal(compiled.audit[1].status, 'blocked');
});

test('unsafe URL schemes and remote plain HTTP are not executable', () => {
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'http://example.com/', 'https://name:password@example.com/']) {
    const compiled = compileRecording(`uiv.goto('${url}');`);
    assert.ok(compiled.errors.length);
    assert.equal(compiled.candidates.length, 0);
  }
  assert.deepEqual(compileRecording("uiv.goto('http://127.0.0.1:3999/form');\nuiv.page.fill('id=name', 'Test');").errors, []);
});

test('quoted semicolons, parentheses, escaped quotes and comments remain literal', () => {
  const source = String.raw`uiv.goto('https://example.com/?next=(form)'); // outside comment
uiv.page.fill('id=name', 'O\'Brien; hello (world)');
uiv.page.fill('id=description', "Line 1\nLine 2");
uiv.page.click('id=next'); // one recorded click`;
  const compiled = compileRecording(source);
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.candidates[0].steps[1].value, "O'Brien; hello (world)");
  assert.equal(compiled.candidates[0].steps[2].value, 'Line 1\nLine 2');
  assert.equal(compiled.actionCount, 4);
});

test('literal page/browser aliases preserve ordered actions', () => {
  const compiled = compileRecording([
    'const p = uiv.page, b = uiv.browser;',
    "uiv.goto('https://example.com/');",
    "p.fill('id=name', 'Example'); b.click('id=next');",
    "b.type('Text at focus');"
  ].join('\n'));
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.audit[0].status, 'declaration');
  assert.deepEqual(compiled.audit[2].actionIds, ['s3', 's3_2']);
  assert.deepEqual(compiled.candidates[0].steps.map(step => step.op), ['goto', 'fill', 'click', 'type']);
  assert.equal(compiled.candidates[0].steps[3].target, undefined);
});

test('sleep, wait, check, uncheck, hover and legacy literal bridge compile', () => {
  const compiled = compileRecording([
    "uiv.goto('https://example.com/');",
    "uiv.sleep('1s');",
    "uiv.$('id=loaded', {timeout: 4});",
    "uiv.page.check('id=checkbox');",
    "uiv.page.uncheck('id=checkbox');",
    "uiv.browser.hover('id=menu');",
    "uiv.run('type', 'id=name', 'Sample');",
    "uiv.run('select', 'id=plan', 'label=Free');",
    "uiv.log('Done');"
  ].join('\n'));
  assert.deepEqual(compiled.errors, []);
  const steps = compiled.candidates[0].steps;
  assert.equal(steps[1].milliseconds, 1000);
  assert.equal(steps[2].milliseconds, 4000);
  assert.equal(steps[7].value, 'Free');
  assert.deepEqual(steps.map(step => step.op), ['goto', 'wait', 'wait', 'check', 'uncheck', 'hover', 'fill', 'select', 'log']);
});

test('unsupported calls, optional lookups and unsafe literal objects cannot become successful no-ops', () => {
  const commands = [
    "uiv.findImage('buy.png');",
    "uiv.desktop.mouse.click('button');",
    "uiv.$('id=optional', {required: false});",
    "uiv.$('id=name', {__proto__: {polluted: true}});",
    "uiv.page.click(uiv.findImage('buy.png'));",
    "uiv.log(`dynamic ${value}`);"
  ];
  for (const command of commands) {
    const compiled = compileRecording(`uiv.goto('https://example.com/');\n${command}`);
    assert.ok(compiled.errors.some(error => error.line === 2), command);
    assert.equal(compiled.audit[1].status, 'blocked');
  }
  assert.equal(Object.prototype.polluted, undefined);
});

test('category selection is not fabricated when only dropdown clicks were recorded', () => {
  const compiled = compileRecording(seed);
  for (const candidate of compiled.candidates.filter(candidate => candidate.origin.includes('tinylaunch'))) {
    assert.ok(candidate.warnings.some(warning => warning.includes('does not contain a category selection')));
    assert.equal(candidate.steps.filter(step => step.target === 'id=categoryId').every(step => step.op === 'click'), true);
    assert.equal(candidate.fields.some(field => field.target === 'id=categoryId'), false);
  }
});

test('a final return to the homepage remains in its original attempt', () => {
  const compiled = compileRecording("uiv.goto('https://example.com/');\nuiv.page.fill('id=name','A');\nuiv.page.click('id=submit');\nuiv.goto('https://example.com/');");
  assert.equal(compiled.candidates.length, 1);
  assert.equal(compiled.candidates[0].steps.length, 4);
});

test('candidate identity distinguishes exact local origins including port and protocol', () => {
  const compiled = compileRecording([
    "uiv.goto('http://127.0.0.1:3911/form');",
    "uiv.page.fill('id=name','A');",
    "uiv.goto('http://127.0.0.1:3912/form');",
    "uiv.page.fill('id=name','B');",
    "uiv.goto('https://127.0.0.1:3912/form');",
    "uiv.page.fill('id=name','C');"
  ].join('\n'));
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.candidates.length, 3);
  assert.equal(new Set(compiled.candidates.map(candidate => candidate.id)).size, 3);
});

test('a recorded array of select options remains a fixed choice without client inputs', () => {
  const compiled = compileRecording("uiv.goto('https://example.com/');\nuiv.page.selectOption('id=platforms', ['Mac', 'Windows']);");
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.candidates[0].fields.length, 0);
  const selection = compiled.candidates[0].steps[1];
  assert.deepEqual(selection.value, ['Mac', 'Windows']);
  assert.equal(selection.fieldId, undefined);
  assert.equal(selection.valueSource, 'recorded');
});

test('literal selectWindow retains its exact source position and switches a run-owned tab slot', () => {
  const source = [
    "uiv.goto('https://example.com/');",
    "uiv.page.click('linkText=Open another tab');",
    "uiv.run('selectWindow', 'tab=1');",
    "uiv.page.fill('id=title', 'Recorded title');",
    "uiv.run('selectWindow', 'tab=0', '');",
    "uiv.page.click('id=continue');"
  ].join('\n');
  const compiled = compileRecording(source);
  assert.deepEqual(compiled.errors, []);
  const candidate = compiled.candidates[0];
  assert.deepEqual(candidate.steps.map(step => step.op), ['goto', 'click', 'switchTab', 'fill', 'switchTab', 'click']);
  assert.deepEqual(candidate.steps.filter(step => step.op === 'switchTab').map(step => [step.line, step.tabIndex]), [[3, 1], [5, 0]]);
  assert.equal(candidate.steps[2].original, source.split('\n')[2]);
  assert.equal(candidate.steps[2].fieldId, undefined);
  assert.equal(candidate.fields.length, 1);
  assert.ok(candidate.warnings.some(warning => warning.includes('unrelated Chrome tabs')));
});

test('UI.Vision tab=-1 is retained as the last recording-owned tab, not a guessed Chrome tab',()=>{
  const source="uiv.goto('https://example.com/');\nuiv.run('selectWindow', 'tab=-1');";
  const compiled=compileRecording(source);
  assert.deepEqual(compiled.errors,[]);
  assert.equal(compiled.candidates[0].steps[1].tabIndex,-1);
  assert.equal(compiled.candidates[0].steps[1].original,source.split('\n')[1]);
});

test('unsupported selectWindow scopes cannot be silently converted to another tab', () => {
  for (const scope of ['title=Google', 'tab=open', 'tab=1.5', 'tab=Infinity', 'tab=9007199254740992']) {
    const compiled = compileRecording(`uiv.goto('https://example.com/');\nuiv.run('selectWindow', '${scope}');`);
    assert.equal(compiled.errors.length, 1);
    assert.equal(compiled.errors[0].line, 2);
    assert.match(compiled.errors[0].message, /only recorded tab=N/);
    assert.equal(compiled.audit[1].status, 'blocked');
  }
});

test('Markdown wrappers around www values normalize consistently for HTTP and HTTPS destinations', () => {
  for (const scheme of ['http', 'https']) {
    const source = `uiv.goto('https://example.com/');\nuiv.page.fill('id=url', '[www.vixeldigitals.com](${scheme}://www.vixeldigitals.com)');`;
    const compiled = compileRecording(source);
    assert.deepEqual(compiled.errors, []);
    assert.equal(compiled.source, source);
    assert.equal(compiled.candidates[0].steps[1].value, 'www.vixeldigitals.com');
    assert.ok(compiled.adjustments.some(adjustment => adjustment.line === 2 && adjustment.reason.includes('Markdown URL wrapper')));
  }
});

test('the supplied additional sites retain all 130 commands as two Directree attempts and one AlternativeTo attempt', () => {
  const source = readFileSync(new URL('../recordings/archive/additional-sites.uiv.txt', import.meta.url), 'utf8');
  const compiled = compileRecording(source);
  assert.equal(compiled.source, source);
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.actionCount, 130);
  assert.equal(compiled.audit.length, 131);
  assert.deepEqual(compiled.candidates.map(candidate => [candidate.origin, candidate.lineStart, candidate.lineEnd, candidate.steps.length, candidate.fields.length]), [
    ['https://www.directree.io', 1, 24, 24, 1],
    ['https://www.directree.io', 25, 44, 20, 1],
    ['https://alternativeto.net', 45, 130, 86, 7]
  ]);
  const steps = compiled.candidates.flatMap(candidate => candidate.steps);
  assert.deepEqual(steps.map(step => step.line), Array.from({ length: 130 }, (_, index) => index + 1));
  assert.deepEqual(steps.filter(step => step.op === 'switchTab').map(step => [step.line, step.tabIndex]), [[119, 1], [120, 0]]);
  assert.equal(steps.filter(step => step.op === 'upload').length, 2);
  assert.equal(steps.filter(step => step.op === 'auth').length, 1);
});

test('AlternativeTo replays every distinct recorded pricing and social choice unchanged', () => {
  const source = readFileSync(new URL('../recordings/archive/additional-sites.uiv.txt', import.meta.url), 'utf8');
  const alternative = compileRecording(source).candidates.find(candidate => candidate.origin === 'https://alternativeto.net');
  const pricing = alternative.steps.filter(step => step.op === 'select' && step.target === 'id=licenseCost');
  assert.deepEqual(pricing.map(step => step.value), ['Free', 'Freemium', 'Free for personal use', 'Commercial', 'Free']);
  assert.deepEqual(pricing.map(step => step.line), [79, 82, 86, 89, 93]);
  assert.ok(pricing.every(step => step.fixedChoice && step.fieldId === undefined));
  const social = alternative.steps.filter(step => step.op === 'select' && step.target !== 'id=licenseCost');
  assert.deepEqual(social.map(step => step.value), ['Facebook', 'LinkedIn']);
  assert.equal(alternative.steps[39].line, 84);
  assert.equal(alternative.steps[39].op, 'click');
  assert.equal(alternative.fields.length, 7);
  assert.deepEqual(alternative.fields.map(field => field.id), ['f001', 'f002', 'f003', 'f004', 'f007', 'f008', 'f009']);
  assert.equal(alternative.fixedChoiceCount, 7);
});

test('terms, radio tiers and explicit checkbox/radio operations are fixed while ordinary text stays replaceable', () => {
  const source = [
    "uiv.goto('https://example.com/form');",
    "uiv.page.fill('id=name', 'Sample');",
    "uiv.page.fill('id=terms', 'on');",
    "uiv.page.fill('name=tier', 'free');",
    "uiv.page.check('id=option');",
    "uiv.page.uncheck('id=option');",
    'uiv.page.fill(\'css=input[type="radio"][name="plan"]\', \'basic\');',
    "uiv.page.fill('id=confirmed', true);",
    "uiv.page.fill('id=description', 'Free');",
    "uiv.page.fill('id=name', 'Updated sample');"
  ].join('\n');
  const compiled = compileRecording(source);
  assert.deepEqual(compiled.errors, []);
  const candidate = compiled.candidates[0];
  assert.deepEqual(candidate.fields.map(field => field.target), ['id=name', 'id=description']);
  assert.equal(candidate.fixedChoiceCount, 6);
  for (const step of candidate.steps.slice(2, 8)) assert.equal(step.fieldId, undefined);
  assert.equal(candidate.steps[8].valueSource, 'client');
  assert.equal(candidate.steps[1].fieldId, candidate.steps[9].fieldId);
  assert.equal(candidate.steps[2].value, 'on');
  assert.equal(candidate.steps[3].value, 'free');
});

test('included TinyLaunch forms request six text/file values, preserving literal terms and tier actions', () => {
  const tiny = compileRecording(seed).candidates.filter(candidate => candidate.origin === 'https://www.tinylaunch.com');
  assert.deepEqual(tiny.map(candidate => candidate.fields.length), [6, 6, 6]);
  for (const candidate of tiny) {
    assert.ok(candidate.fields.every(field => !['boolean', 'select'].includes(field.type)));
    for (const step of candidate.steps.filter(step => step.op === 'fill' && ['id=terms', 'name=tier'].includes(step.target))) {
      assert.equal(step.fieldId, undefined);
      assert.equal(step.valueSource, 'recorded');
      assert.equal(step.value, step.target === 'id=terms' ? 'on' : 'free');
    }
  }
});

test('normal navigation within a multipage form is not mistaken for a dashboard-return attempt', () => {
  const compiled = compileRecording([
    "uiv.goto('https://example.com/start');",
    "uiv.page.fill('id=name','Sample');",
    "uiv.goto('https://example.com/details');",
    "uiv.page.fill('id=description','Details');"
  ].join('\n'));
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.candidates.length, 1);
  assert.equal(compiled.candidates[0].steps.length, 4);
});

test('code fences, CRLF and byte-order marks are auditable transport formatting', () => {
  const source = '\uFEFF```js\r\nuiv.goto(\'https://example.com/\');\r\nuiv.page.fill(\'id=name\',\'A\');\r\n```';
  const compiled = compileRecording(source);
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.source, source);
  assert.equal(compiled.audit.length, 4);
  assert.equal(compiled.statistics.formatting, 2);
  assert.equal(compiled.adjustments.length, 3);
});

test('Markdown fakepath filename punctuation is repaired without introducing a backslash in the filename', () => {
  const source = String.raw`uiv.goto('https://example.com/');
uiv.page.fill('id=logo', 'C:\\\fakepath\\\a\_logo\.jpg');`;
  const compiled = compileRecording(source);
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.candidates[0].steps[1].value, 'C:\\fakepath\\a_logo.jpg');
  assert.equal(compiled.candidates[0].steps[1].op, 'upload');
  assert.ok(normalizeRecording(source).adjustments.some(adjustment => adjustment.reason.includes('fakepath')));
});

test('source size, deep literal objects and malformed strings fail without evaluating code', () => {
  assert.throws(() => compileRecording('x'.repeat(1_000_001)), /larger than 1 MB/);
  assert.throws(() => compileRecording(null), /must be a string/);
  const source = "uiv.goto('https://example.com/');\nuiv.page.fill('id=name','unterminated);";
  assert.equal(compileRecording(source).errors[0].line, 2);
});
