/**
 * Compile a UI.Vision recording into ordered, data-bound browser steps.
 *
 * This is a deliberately small literal-command compiler, not a JavaScript
 * runtime. Pasted JavaScript is never evaluated. Unsupported executable lines
 * are errors and must prevent an import, not disappear from a partial recipe.
 */

const MAX_SOURCE_LENGTH = 1_000_000;
const MAX_LINES = 20_000;
const KNOWN_AUTH_HOSTS = new Set(['accounts.google.com']);
const LOCATOR_PREFIXES = new Set(['css', 'xpath', 'id', 'name', 'linkText', 'link', 'label']);
const INPUT_OPS = new Set(['fill', 'select', 'upload', 'type']);
export const VALUE_BINDING_VERSION = 2;

function issue(line, message) { return { line, message }; }
function unique(values) { return [...new Set(values)]; }

/** Normalize transport formatting without changing the saved original. */
export function normalizeRecording(source) {
  const adjustments = [];
  const lines = source.split('\n').map((original, index) => {
    let line = original;
    const reasons = [];
    if (line.endsWith('\r')) { line = line.slice(0, -1); reasons.push('CRLF line ending'); }
    if (index === 0 && line.startsWith('\uFEFF')) { line = line.slice(1); reasons.push('UTF-8 byte-order mark'); }
    const leadingSpaces = /^(\s*)((?:(?:&#x20;|&#32;|&nbsp;)\s*)+)/i;
    if (leadingSpaces.test(line)) {
      line = line.replace(leadingSpaces, (_, indent, encoded) => indent + encoded.replace(/&#x20;|&#32;|&nbsp;/gi, ' '));
      reasons.push('Pasted HTML indentation');
    }
    // Chat formatting sometimes places one Markdown continuation slash after
    // every complete line. Do not consume legitimate escapes inside strings.
    if (/^(?:\s*\\\s*|.*[;{}]\s*\\\s*|\s*\/\/.*\\\s*)$/.test(line)) {
      line = line.replace(/\\\s*$/, '');
      reasons.push('Markdown line continuation');
    }
    // Markdown quotes the delimiter backticks in the stock UI.Vision demo.
    if (/uiv\.log\(\s*\\`/.test(line)) {
      line = line.replace(/\\`/g, '`');
      reasons.push('Markdown-escaped template delimiters');
    }
    line = line.replace(/\[((?:https?:\/\/|www\.)[^\]\r\n]+)\]\((https?:\/\/[^)\r\n]+)\)/g, (whole, label, href) => {
      if (label !== href && !(/^www\./.test(label) && (href === `https://${label}` || href === `http://${label}`))) return whole;
      reasons.push('Markdown URL wrapper');
      return label;
    });
    // A file input recording only contains a browser-generated placeholder.
    // Chat exports often add a third slash; repair that marker as a string,
    // while the compiler requires real file bytes when the recipe is run.
    line = line.replace(/(['"])([A-Za-z]:\\+fakepath\\+[^'"\r\n]*)\1/g, (whole, quote, path) => {
      const marker = /^([A-Za-z]:)\\+fakepath\\+(.*)$/.exec(path);
      const filename = marker[2].replace(/\\([_*\.@:\[\]()])/g, '$1');
      const fixed = marker[1] + '\\\\fakepath\\\\' + filename;
      const result = quote + fixed + quote;
      if (result !== whole) reasons.push('Escaped fakepath marker');
      return result;
    });
    if (line !== original) adjustments.push({ line: index + 1, reason: unique(reasons).join('; ') || 'Pasted formatting' });
    return line;
  });
  return { lines, normalizedSource: lines.join('\n'), adjustments };
}

/** A non-executing JavaScript literal reader. */
class LiteralReader {
  constructor(text) { this.text = text; this.pos = 0; }
  ws() { while (/\s/.test(this.text[this.pos] || '') && this.pos < this.text.length) this.pos++; }
  fail(message) { throw new Error(`${message} (argument character ${this.pos + 1})`); }
  string() {
    const quote = this.text[this.pos++];
    let result = '';
    while (this.pos < this.text.length) {
      const char = this.text[this.pos++];
      if (char === quote) return result;
      if (quote === '`' && char === '$' && this.text[this.pos] === '{') this.fail('Template expressions are not recorded literal values');
      if (char === '\n' || char === '\r') this.fail('A quoted value cannot contain a raw line break');
      if (char !== '\\') { result += char; continue; }
      if (this.pos >= this.text.length) this.fail('Unterminated string escape');
      const escape = this.text[this.pos++];
      const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' };
      if (escape in escapes) { result += escapes[escape]; continue; }
      if (escape === 'x' || escape === 'u') {
        if (escape === 'u' && this.text[this.pos] === '{') {
          this.pos++;
          const end = this.text.indexOf('}', this.pos);
          const hex = end >= 0 ? this.text.slice(this.pos, end) : '';
          if (!/^[\da-f]{1,6}$/i.test(hex) || parseInt(hex, 16) > 0x10FFFF) this.fail('Invalid Unicode escape');
          result += String.fromCodePoint(parseInt(hex, 16));
          this.pos = end + 1;
        } else {
          const count = escape === 'x' ? 2 : 4;
          const hex = this.text.slice(this.pos, this.pos + count);
          if (hex.length !== count || !/^[\da-f]+$/i.test(hex)) this.fail('Invalid character escape');
          result += String.fromCharCode(parseInt(hex, 16));
          this.pos += count;
        }
        continue;
      }
      if (/[1-9]/.test(escape)) this.fail('Legacy numeric escapes are not supported');
      // JavaScript's non-escape characters also undo Markdown \_, \*, \.
      result += escape;
    }
    this.fail('Unterminated quoted value');
  }
  value(depth = 0) {
    if (depth > 12) this.fail('Literal nesting is too deep');
    this.ws();
    const char = this.text[this.pos];
    if (char === "'" || char === '"' || char === '`') return this.string();
    if (char === '[') {
      this.pos++;
      const values = [];
      this.ws();
      if (this.text[this.pos] === ']') { this.pos++; return values; }
      while (true) {
        values.push(this.value(depth + 1));
        this.ws();
        if (this.text[this.pos] === ']') { this.pos++; return values; }
        if (this.text[this.pos++] !== ',') this.fail('Expected a comma or closing bracket');
        this.ws();
        if (this.text[this.pos] === ']') { this.pos++; return values; }
      }
    }
    if (char === '{') {
      this.pos++;
      const values = Object.create(null);
      this.ws();
      if (this.text[this.pos] === '}') { this.pos++; return values; }
      while (true) {
        this.ws();
        let key;
        if (this.text[this.pos] === "'" || this.text[this.pos] === '"') key = this.string();
        else {
          const match = /^[A-Za-z_$][\w$]*/.exec(this.text.slice(this.pos));
          if (!match) this.fail('Expected a literal object key');
          key = match[0]; this.pos += key.length;
        }
        if (['__proto__', 'prototype', 'constructor'].includes(key)) this.fail('Unsafe literal object key');
        this.ws();
        if (this.text[this.pos++] !== ':') this.fail('Expected a colon after the object key');
        values[key] = this.value(depth + 1);
        this.ws();
        if (this.text[this.pos] === '}') { this.pos++; return values; }
        if (this.text[this.pos++] !== ',') this.fail('Expected a comma or closing brace');
        this.ws();
        if (this.text[this.pos] === '}') { this.pos++; return values; }
      }
    }
    const word = /^(true|false|null)\b/.exec(this.text.slice(this.pos));
    if (word) { this.pos += word[0].length; return word[0] === 'null' ? null : word[0] === 'true'; }
    const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.text.slice(this.pos));
    if (number) {
      this.pos += number[0].length;
      const result = Number(number[0]);
      if (!Number.isFinite(result)) this.fail('Number must be finite');
      return result;
    }
    this.fail('Only literal command arguments are supported; variables, function calls and expressions need an explicit adapter');
  }
  args() {
    const values = [];
    this.ws();
    if (this.pos === this.text.length) return values;
    while (true) {
      values.push(this.value());
      this.ws();
      if (this.pos === this.text.length) return values;
      if (this.text[this.pos++] !== ',') this.fail('Expected a comma between arguments');
      this.ws();
      if (this.pos === this.text.length) return values;
    }
  }
}

function statementsOnLine(line) {
  const result = [];
  let quote = null;
  let escaped = false;
  let depth = 0;
  let current = '';
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quote) {
      current += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; current += char; continue; }
    if (char === '/' && line[i + 1] === '/') break;
    if ('([{'.includes(char)) depth++;
    if (')]}'.includes(char)) depth--;
    if (char === ';' && depth === 0) {
      if (current.trim()) result.push(current.trim());
      current = '';
    } else current += char;
  }
  if (current.trim()) result.push(current.trim());
  return result;
}

function requireArgs(args, minimum, maximum = minimum) {
  if (args.length < minimum || args.length > maximum) throw new Error(`This command expects ${minimum === maximum ? minimum : `${minimum}–${maximum}`} argument(s), got ${args.length}`);
}
function stringArg(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a nonempty quoted string`);
  return value;
}
function locatorArg(value) {
  const target = stringArg(value, 'Target');
  const prefix = /^([A-Za-z]+)=/.exec(target);
  if (prefix && !LOCATOR_PREFIXES.has(prefix[1])) throw new Error(`Unsupported locator prefix ${prefix[1]}=`);
  return target;
}
function navigationUrl(value) {
  const raw = stringArg(value, 'URL');
  let url;
  try { url = new URL(raw); } catch { throw new Error('Navigation needs a complete http:// or https:// URL'); }
  if (url.username || url.password || [...url.searchParams.keys()].some(key=>/^(access_token|refresh_token|id_token|code|password|client_secret|api_key)$/i.test(key))) throw new Error('Navigation URLs must not contain credentials or authorization codes');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('Navigation supports HTTPS sites and local HTTP test pages only');
  return url.href;
}
function waitMilliseconds(value) {
  let milliseconds;
  if (typeof value === 'number') milliseconds = value;
  else if (typeof value === 'string') {
    const match = /^(\d+(?:\.\d+)?)\s*(ms|s|seconds?|milliseconds?)?$/.exec(value.trim());
    if (match) milliseconds = Number(match[1]) * (match[2]?.startsWith('s') ? 1000 : 1);
  }
  if (!Number.isFinite(milliseconds) || milliseconds < 0 || milliseconds > 300_000) throw new Error('Wait must be between 0 and 300000 ms, for example 500 or "1s"');
  return milliseconds;
}

function createStep(command, args, line, original, position) {
  const step = { id: `s${line}${position ? `_${position + 1}` : ''}`, line, original, command };
  if (command === 'goto') {
    requireArgs(args, 1);
    step.op = 'goto'; step.url = navigationUrl(args[0]);
    if (KNOWN_AUTH_HOSTS.has(new URL(step.url).hostname)) {
      step.op = 'auth'; step.auth = true; step.originalAction = 'goto';
    }
    return step;
  }
  if (['page.click', 'browser.click', 'page.doubleClick', 'browser.doubleClick'].includes(command)) {
    requireArgs(args, 1);
    step.op = 'click'; step.target = locatorArg(args[0]);
    step.tier = command.startsWith('browser.') ? 'browser' : 'page';
    if (command.endsWith('doubleClick')) step.clickCount = 2;
    if (/yDmH0d/.test(step.target)) {
      step.op = 'auth'; step.auth = true; step.originalAction = 'click';
    }
    return step;
  }
  if (['page.fill', 'page.type'].includes(command)) {
    requireArgs(args, 2);
    step.op = command === 'page.type' ? 'type' : 'fill';
    step.target = locatorArg(args[0]); step.value = args[1];
    if(/password|passwd|passcode|one.?time.?code|access.?token|client.?secret|api.?key|otp/i.test(step.target))throw new Error('Remove credential inputs from the recording. Use the separate website sign-in flow.');
    if (!['string', 'number', 'boolean'].includes(typeof step.value)) throw new Error('Field values must be quoted strings, numbers or booleans');
    if (typeof step.value === 'string' && /^[a-z]:\\fakepath\\/i.test(step.value)) step.op = 'upload';
    return step;
  }
  if (command === 'browser.type') {
    requireArgs(args, 1);
    if (!['string', 'number'].includes(typeof args[0])) throw new Error('Typed text must be a literal string or number');
    return { ...step, op: 'type', value: args[0], tier: 'browser' };
  }
  if (command === 'page.selectOption') {
    requireArgs(args, 2);
    const option = args[1];
    if (typeof option !== 'string' && !(Array.isArray(option) && option.every(v => typeof v === 'string'))) throw new Error('selectOption supports an exact option label/value or an array of labels/values');
    return { ...step, op: 'select', target: locatorArg(args[0]), value: option };
  }
  if (['page.check', 'page.uncheck'].includes(command)) {
    requireArgs(args, 1);
    return { ...step, op: command === 'page.check' ? 'check' : 'uncheck', target: locatorArg(args[0]) };
  }
  if (['page.hover', 'browser.hover'].includes(command)) {
    requireArgs(args, 1);
    return { ...step, op: 'hover', target: locatorArg(args[0]), tier: command.startsWith('browser.') ? 'browser' : 'page' };
  }
  if (command === 'sleep') {
    requireArgs(args, 1);
    return { ...step, op: 'wait', milliseconds: waitMilliseconds(args[0]) };
  }
  if (command === '$') {
    requireArgs(args, 1, 2);
    if (args[1] != null && (typeof args[1] !== 'object' || Array.isArray(args[1]))) throw new Error('Element options must be a literal object');
    if (args[1] && Object.keys(args[1]).some(key => !['timeout', 'required'].includes(key))) throw new Error('Only timeout and required element options are supported');
    const timeout = args[1]?.timeout ?? 15;
    if (typeof timeout !== 'number' || timeout < 0 || timeout > 300) throw new Error('Element timeout must be 0–300 seconds');
    if (args[1]?.required === false) throw new Error('Optional element lookup needs a conditional adapter; it cannot be silently skipped');
    return { ...step, op: 'wait', target: locatorArg(args[0]), milliseconds: timeout * 1000 };
  }
  if (command === 'log') {
    requireArgs(args, 1, 2);
    if (typeof args[0] !== 'string') throw new Error('Log messages must be literal strings');
    return { ...step, op: 'log', message: args[0] };
  }
  if (command === 'run') {
    requireArgs(args, 1, 3);
    const legacy = String(args[0]).toLowerCase();
    if (legacy === 'selectwindow') {
      requireArgs(args, 2, 3);
      const scope = stringArg(args[1], 'Window target');
      const match = /^tab=(-1|0|[1-9]\d*)$/.exec(scope);
      if (!match || !Number.isSafeInteger(Number(match[1]))) throw new Error('selectWindow supports only recorded tab=N slots or tab=-1 (the last opened recording-owned tab)');
      if (args[2] !== undefined && args[2] !== '') throw new Error('selectWindow does not accept an extra value argument');
      return { ...step, command: `run:${args[0]}`, op: 'switchTab', tabIndex: Number(match[1]) };
    }
    const mappings = { open: 'goto', click: 'page.click', type: 'page.fill', select: 'page.selectOption', check: 'page.check', uncheck: 'page.uncheck', pause: 'sleep' };
    if (!mappings[legacy]) throw new Error(`Unsupported legacy command ${args[0]}`);
    let legacyArgs = args.slice(1);
    if (['open', 'click', 'check', 'uncheck', 'pause'].includes(legacy)) legacyArgs = legacyArgs.slice(0, 1);
    if (legacy === 'select' && typeof legacyArgs[1] === 'string') legacyArgs[1] = legacyArgs[1].replace(/^(?:label|value)=/, '');
    const translated = createStep(mappings[legacy], legacyArgs, line, original, position);
    return { ...translated, command: `run:${args[0]}` };
  }
  throw new Error(`Unsupported UI.Vision command uiv.${command}; this line was not imported as a runnable step`);
}

// Exactly the stock sample, never a blanket exception for code near ui.vision.
const DEMO_STATEMENTS = [
  /^uiv\.goto\(\s*(['"])https:\/\/ui\.vision\/?\1\s*\)\s*;?$/,
  /^const\s+title\s*=\s*uiv\.evaluate\(\s*(['"])return document\.title\1\s*\)\s*;?$/,
  /^uiv\.log\(\s*`Page title: \$\{title\}`\s*\)\s*;?$/,
  /^const\s+headlines\s*=\s*uiv\.\$\$\(\s*(['"])css=h2\1\s*,\s*\{\s*required:\s*false\s*\}\s*\)\s*;?$/,
  /^uiv\.log\(\s*`Found \$\{headlines\.length\} h2 elements`\s*\)\s*;?$/,
  /^headlines\.slice\(\s*0,\s*3\s*\)\.forEach\(\s*\(h,\s*i\)\s*=>\s*\{$/,
  /^uiv\.log\(\s*`h2 #\$\{i \+ 1\}: \$\{h\.text\}`\s*\)\s*;?$/,
  /^\}\)\s*;?$/,
  /^if\s*\(headlines\.length\s*>\s*0\s*&&\s*uiv\.getVar\(\s*(['"])!BROWSER\1\s*\)\s*!==\s*(['"])firefox\2\s*\)\s*\{$/,
  /^uiv\.browser\.hover\(\s*headlines\[0\]\s*\)\s*;?$/,
  /^\}$/
];

function findDemoLines(lines) {
  const demo = new Set();
  for (let start = 0; start < lines.length; start++) {
    if (!DEMO_STATEMENTS[0].test(lines[start].trim())) continue;
    const significant = [];
    for (let end = start; end < lines.length && significant.length < DEMO_STATEMENTS.length; end++) {
      const trimmed = lines[end].trim();
      if (trimmed && !trimmed.startsWith('//')) significant.push({ index: end, text: trimmed });
    }
    if (significant.length === DEMO_STATEMENTS.length && significant.every((item, i) => DEMO_STATEMENTS[i].test(item.text))) {
      for (const item of significant) demo.add(item.index);
    }
  }
  return demo;
}

function fieldIdentifier(target) {
  if (!target) return '';
  const direct = /^(?:id|name|label)=(.+)$/.exec(target);
  if (direct) return direct[1];
  const simpleCss = /^(?:css=)?#([\w-]+)$/.exec(target);
  if (simpleCss) return simpleCss[1];
  const attribute = /(?:\[@(?:id|name)=|\[(?:id|name)=)['"]([^'"]+)['"]\]$/.exec(target);
  if (attribute) return attribute[1];
  return '';
}
function recordedChoiceKind(step) {
  if (step.op === 'select') return 'select';
  if (step.op === 'check' || step.op === 'uncheck') return 'boolean';
  if (!['fill', 'type'].includes(step.op)) return null;
  const identifier = fieldIdentifier(step.target).toLowerCase().replace(/[-_\s]/g, '');
  if (typeof step.value === 'boolean' || /^(terms|acceptterms|termsaccepted|agreeterms|agreement)$/.test(identifier)) return 'boolean';
  if (identifier === 'tier') return 'radio';
  const explicitType = /@?type\s*=\s*['"](checkbox|radio)['"]/.exec(step.target || '');
  if (explicitType) return explicitType[1] === 'radio' ? 'radio' : 'boolean';
  return null;
}
function fieldType(step) {
  if (step.op === 'upload') return 'file';
  if (step.op === 'select') return 'select';
  const name = fieldIdentifier(step.target).toLowerCase();
  if (typeof step.value === 'boolean' || /^(terms|accept[-_]?terms|terms[-_]?accepted|agree[-_]?terms|agreement)$/.test(name)) return 'boolean';
  if (/textarea(?:\[\d+\])?$/.test(step.target || '') || /^(description|long[-_]?description|short[-_]?description|content|bio)$/.test(name)) return 'textarea';
  if (/^(url|website|website[-_]?url|product[-_]?url)$/.test(name) || /^(?:https?:\/\/|www\.)/i.test(String(step.value))) return 'url';
  return 'text';
}
function fieldLabel(step, number) {
  let name = fieldIdentifier(step.target);
  if (!name) return step.target ? `Field ${number}` : `Focused text ${number}`;
  const labels = { url: 'Website URL', website: 'Website URL', websiteurl: 'Website URL', producturl: 'Product URL', productname: 'Product name', name: 'Name', tagline: 'Tagline', logo: 'Logo', screenshots: 'Screenshots', screenshot: 'Screenshot', terms: 'Accept terms', categoryid: 'Category', description: 'Description', tier: 'Tier' };
  const key = name.replace(/[-_\s]/g, '').toLowerCase();
  if (labels[key]) return labels[key];
  name = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim();
  return name.slice(0, 1).toUpperCase() + name.slice(1);
}
function siteName(origin) {
  const hostname = new URL(origin).hostname.replace(/^www\./, '');
  return hostname;
}
function isRootGoto(step) { return step.op === 'goto' && new URL(step.url).pathname === '/'; }
function hasFutureInput(actions, start, origin) {
  for (let i = start; i < actions.length; i++) {
    if (actions[i].op === 'goto' && new URL(actions[i].url).origin !== origin) return false;
    if (INPUT_OPS.has(actions[i].op)) return true;
  }
  return false;
}

function annotateAuthBlocks(candidate) {
  candidate.authBlocks = [];
  for (let index = 0; index < candidate.steps.length; index++) {
    if (candidate.steps[index].op !== 'auth') continue;
    const first = index;
    while (index + 1 < candidate.steps.length && candidate.steps[index + 1].op === 'auth') index++;
    const last = index;
    const authSteps = candidate.steps.slice(first, last + 1);
    const after = candidate.steps.slice(last + 1).find(step => step.op !== 'auth' && step.target);
    const entrySteps = [];
    for (let previous = first - 1; previous >= 0; previous--) {
      const step = candidate.steps[previous];
      if (step.op !== 'click') break;
      const link = /^(?:linkText|link)=(.*)$/i.exec(step.target || '');
      // Product entry links are ordinary workflow navigation, even when a
      // Google sign-in page follows. Never treat them as a login shortcut.
      if (link && /^(?:Submit Product|Submit a tool|Launch tool)$/i.test(link[1].trim())) break;
      if (link && !/\b(?:log\s*in|sign\s*(?:in|up)|continue with|google|authenticate)\b/i.test(link[1])) break;
      entrySteps.unshift(step);
    }
    const id = `auth-${authSteps[0].id}`;
    const block = {
      id,
      entryStepIds: entrySteps.map(step => step.id),
      authStepIds: authSteps.map(step => step.id),
      afterStepId: after?.id || null,
      afterTarget: after?.target || null
    };
    candidate.authBlocks.push(block);
    for (const step of [...entrySteps, ...authSteps]) {
      step.authBlockId = id;
      step.authAfterTarget = block.afterTarget;
      step.authAfterStepId = block.afterStepId;
    }
    for (const step of entrySteps) step.authEntry = true;
  }
}

function makeCandidates(actions, recordingName, errors) {
  const candidates = [];
  const counts = new Map();
  const identityCounts = new Map();
  let candidate = null;
  let hasInputs = false;
  const prefix = [];
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (action.op === 'goto') {
      const origin = new URL(action.url).origin;
      const previous = actions[i - 1];
      const afterDashboard = previous?.op === 'click' && /^(?:linkText|link)=Dashboard$/i.test(previous.target?.trim() || '');
      const shouldSplit = !candidate || candidate.origin !== origin || (hasInputs && (isRootGoto(action) || afterDashboard) && hasFutureInput(actions, i + 1, origin));
      if (shouldSplit) {
        const attempt = (counts.get(origin) || 0) + 1;
        counts.set(origin, attempt);
        const parsedOrigin = new URL(origin);
        const hostId = parsedOrigin.hostname.replace(/^www\./, '').replace(/[^a-z\d]+/gi, '-').toLowerCase();
        const identity = `${hostId}${parsedOrigin.port ? `-p${parsedOrigin.port}` : ''}${parsedOrigin.protocol === 'https:' ? '' : '-http'}`;
        const identityCount = (identityCounts.get(identity) || 0) + 1;
        identityCounts.set(identity, identityCount);
        const id = `${identity}-${identityCount}`;
        candidate = { id, name: `${siteName(origin)} · attempt ${attempt}`, origin, startUrl: action.url, lineStart: prefix[0]?.line || action.line, lineEnd: action.line, steps: prefix.splice(0), fields: [], warnings: [], attempt };
        candidates.push(candidate);
        hasInputs = false;
      }
    }
    if (!candidate) {
      if (action.op === 'log' || (action.op === 'wait' && !action.target)) prefix.push(action);
      else errors.push(issue(action.line, 'A recording must navigate to its website before interacting with a page'));
      continue;
    }
    candidate.steps.push(action);
    candidate.lineEnd = action.line;
    if (INPUT_OPS.has(action.op)) hasInputs = true;
  }
  if (prefix.length) errors.push(issue(prefix[0].line, 'No website navigation was recorded'));
  for (const entry of candidates) {
    annotateAuthBlocks(entry);
    const fieldsByTarget = new Map();
    // Keep the former per-target slot numbering for persisted text/file data.
    // Fixed choices still reserve their old slot, but never become a client
    // input or override another occurrence's recorded value.
    const valueSlots = new Map();
    for (const step of entry.steps) {
      const choiceKind = recordedChoiceKind(step);
      if (choiceKind) {
        step.valueSource = 'recorded';
        step.fixedChoice = true;
        step.choiceKind = choiceKind;
      }
      if (!INPUT_OPS.has(step.op)) continue;
      const key = `${step.op}|${step.target || `@focused:${step.id}`}`;
      if (!valueSlots.has(key)) valueSlots.set(key, valueSlots.size + 1);
      if (choiceKind) continue;
      let field = fieldsByTarget.get(key);
      if (!field) {
        const number = valueSlots.get(key);
        const type = fieldType(step);
        field = { id: `f${String(number).padStart(3, '0')}`, label: fieldLabel(step, number), type, op: step.op, required: true, sample: step.value, target: step.target || '@focused', lines: [], recordedSamples: [] };
        if (type === 'file') field.multiple = /screenshots/i.test(fieldIdentifier(step.target));
        fieldsByTarget.set(key, field);
        entry.fields.push(field);
      }
      field.lines.push(step.line);
      if (!field.recordedSamples.some(value => JSON.stringify(value) === JSON.stringify(step.value))) field.recordedSamples.push(step.value);
      step.fieldId = field.id;
      step.valueSource = 'client';
    }
    if (entry.steps.some(step => step.op === 'auth')) entry.warnings.push('Google authentication uses the selected sign-in preference. Recorded Google clicks remain explicit auth steps; the runner matches the supplied email and verifies basic Continue, otherwise requests manual sign-in. Positional account clicks are never replayed.');
    if (entry.steps.some(step => step.op === 'switchTab')) entry.warnings.push('Recorded tab numbers refer only to this run: tab=0 is its initial tab and later slots are tabs opened by the run. The recorded slot must exist; unrelated Chrome tabs are never used as replacements.');
    if (entry.fields.some(field => /^Field \d+$/.test(field.label))) entry.warnings.push('This recording contains fields with positional XPath selectors. Their labels cannot be recovered from the recording; use the shown sample and target to name each field.');
    if (entry.steps.some(step => /base-ui-|_R_|_r_|\/html\/body/.test(step.target || ''))) entry.warnings.push('Some recorded selectors depend on page position or generated IDs. A changed live page stops the run at the exact affected source line; it is not counted as success.');
    if (entry.fields.some(field => field.type === 'file')) entry.warnings.push('Recorded C:\\fakepath values contain no image bytes. Choose real files in the run form; the server saves those files and the runner uploads them.');
    const clicksWithoutSelection = unique(entry.steps.filter(step => step.op === 'click' && /(?:id|name)=categoryId$/i.test(step.target || '') && !entry.steps.some(other => other.target === step.target && ['fill', 'select'].includes(other.op))).map(step => step.target));
    for (const target of clicksWithoutSelection) entry.warnings.push(`The recording only opens ${target}; it does not contain a category selection. A missing choice cannot be inferred from those clicks.`);
    const repeatedGotos = entry.steps.some((step, i) => i > 0 && step.op === 'goto' && entry.steps[i - 1].op === 'goto' && entry.steps[i - 1].url === step.url);
    if (repeatedGotos) entry.warnings.push('Repeated recorded navigations are retained and will be replayed in their original order.');
    entry.actionCount = entry.steps.length;
    entry.recordingName = recordingName;
    entry.bindingVersion = VALUE_BINDING_VERSION;
    entry.fixedChoiceCount = entry.steps.filter(step => step.fixedChoice).length;
  }
  if (candidates.length === 1 && recordingName && recordingName !== 'Recording') candidates[0].name = recordingName;
  return candidates;
}

/**
 * @param {string} source Original UI.Vision JavaScript recording.
 * @param {{name?: string}} options
 * @returns {object} Ordered candidates, generated inputs and full source audit.
 */
export function compileRecording(source, { name = 'Recording' } = {}) {
  if (typeof source !== 'string') throw new TypeError('Recording source must be a string');
  if (source.length > MAX_SOURCE_LENGTH) throw new RangeError('Recording is larger than 1 MB');
  const normalized = normalizeRecording(source);
  if (normalized.lines.length > MAX_LINES) throw new RangeError('Recording has too many lines');
  const originalLines = source.split('\n');
  const demoLines = findDemoLines(normalized.lines);
  const actions = [];
  const audit = [];
  const errors = [];
  const aliases = new Map([['uiv', '']]);
  let blockComment = false;
  for (let index = 0; index < normalized.lines.length; index++) {
    const line = index + 1;
    const text = normalized.lines[index].trim();
    const item = { line, status: 'blank', reason: 'Blank line' };
    audit.push(item);
    if (!text) continue;
    if (/^```(?:javascript|js)?\s*$/.test(text)) { item.status = 'formatting'; item.reason = 'Markdown code fence'; continue; }
    if (blockComment || text.startsWith('/*')) {
      item.status = 'comment'; item.reason = 'Source comment';
      if (text.includes('*/')) {
        blockComment = false;
        if (text.slice(text.indexOf('*/') + 2).trim()) {
          item.status = 'blocked'; item.reason = 'Put executable commands on their own line after a block comment';
          errors.push(issue(line, item.reason));
        }
      } else blockComment = true;
      continue;
    }
    if (text.startsWith('//')) { item.status = 'comment'; item.reason = 'Source comment'; continue; }
    if (demoLines.has(index)) { item.status = 'demo'; item.reason = 'Recognized Ui.Vision starter demo; saved verbatim, not part of a site submission'; continue; }
    const statements = statementsOnLine(text);
    const lineActions = [];
    let declarations = 0;
    for (let position = 0; position < statements.length; position++) {
      const statement = statements[position];
      try {
        const aliasStatement = /^(?:const|let|var)\s+(.+)$/.exec(statement);
        if (aliasStatement) {
          const assignments = aliasStatement[1].split(',').map(value => /^\s*([A-Za-z_$][\w$]*)\s*=\s*uiv\.(page|browser)\s*$/.exec(value));
          if (assignments.some(value => !value)) throw new Error('Declarations may only alias uiv.page or uiv.browser; other JavaScript expressions are not executed');
          for (const alias of assignments) {
            if (alias[1] === 'uiv' || aliases.has(alias[1])) throw new Error('UI.Vision aliases cannot be reassigned');
            aliases.set(alias[1], alias[2]); declarations++;
          }
          continue;
        }
        const call = /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*|\.\$)*)\s*\((.*)\)$/.exec(statement);
        if (!call) throw new Error('Unsupported executable JavaScript. Paste literal UI.Vision commands; control flow and expressions require an explicit adapter');
        const parts = call[1].split('.');
        const owner = parts.shift();
        if (!aliases.has(owner)) throw new Error(`Unknown command object ${owner}; arbitrary JavaScript is not executed`);
        const command = [aliases.get(owner), ...parts].filter(Boolean).join('.');
        const args = new LiteralReader(call[2]).args();
        const step = createStep(command, args, line, originalLines[index], position);
        if(step.op==='type'&&!step.target&&/password|passwd|passcode|otp/i.test(actions.at(-1)?.target||''))throw new Error('Remove recorded password input. Use the separate sign-in flow.');
        actions.push(step); lineActions.push(step);
      } catch (error) {
        errors.push(issue(line, error.message));
        item.status = 'blocked'; item.reason = error.message;
      }
    }
    if (item.status === 'blocked') continue;
    if (lineActions.length) {
      item.status = lineActions.every(step => step.op === 'auth') ? 'auth' : 'action';
      item.reason = item.status === 'auth' ? 'Original authentication action retained for manual site sign-in' : 'Recorded command retained in sequence';
      item.actionId = lineActions[0].id;
      if (lineActions.length > 1) item.actionIds = lineActions.map(step => step.id);
    } else if (declarations) {
      item.status = 'declaration'; item.reason = 'Literal UI.Vision command alias';
    } else {
      item.status = 'blocked'; item.reason = 'No supported recorded command found'; errors.push(issue(line, item.reason));
    }
  }
  if (blockComment) errors.push(issue(normalized.lines.length, 'Unterminated block comment'));
  const candidates = makeCandidates(actions, name, errors);
  if (!candidates.length && !errors.length) errors.push(issue(1, 'No executable site recording was found; record navigation and form actions first'));
  for (const error of errors) {
    const item = audit[error.line - 1];
    if (item && item.status !== 'blocked') { item.status = 'blocked'; item.reason = error.message; }
  }
  const counts = Object.fromEntries(unique(audit.map(item => item.status)).map(status => [status, audit.filter(item => item.status === status).length]));
  return {
    version: 1, bindingVersion: VALUE_BINDING_VERSION, source, normalizedSource: normalized.normalizedSource,
    adjustments: normalized.adjustments, audit, errors, candidates,
    actionCount: actions.length,
    statistics: { totalLines: normalized.lines.length, actionCount: actions.length, candidateCount: candidates.length, normalizedLines: normalized.adjustments.length, ...counts }
  };
}
