const KR_ID = /^KR-[1-9][0-9]*$/;
const VERSION = '<!-- sp-okr:v1 -->';
const INITIAL_RESULT = '未验证';
const ACCEPTANCE = { met: '已达成', not_met: '未达成', unverified: INITIAL_RESULT };

export class ReviewError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

export const hasFields = (value, ...fields) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === fields.length &&
  fields.every((key) => Object.hasOwn(value, key));

const invalidFormat = () => {
  throw new ReviewError('invalid_note_format');
};

const invalidUpdate = () => {
  throw new ReviewError('invalid_update');
};

const decimal = (text) =>
  /^-?[0-9]+(?:\.[0-9]+)?$/.test(text) && Number.isFinite(Number(text));

const decimalText = (value) =>
  value.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 21 });

const textField = (value) =>
  typeof value === 'string' &&
  value.isWellFormed() &&
  value.trim() === value &&
  value.length > 0 &&
  !/[\p{Cc}\u2028\u2029]/u.test(value) &&
  !/sp-okr:/i.test(value);

const MARKDOWN_META = /[\\`*_\[\]<>~&]/g;
const escapeText = (value) => value.replace(MARKDOWN_META, '\\$&');

const readText = (value) => {
  const text = value.replace(/\\([\\`*_\[\]<>~&])/g, '$1');
  if (!textField(text) || escapeText(text) !== value) invalidFormat();
  return text;
};

const codeSpan = (value) => {
  let width = 1;
  for (const [run] of value.matchAll(/`+/g)) width = Math.max(width, run.length + 1);
  const fence = '`'.repeat(width);
  return `${fence} ${value} ${fence}`;
};

const readEvidence = (row) => {
  const entry = /^  - (`+) (.+) \1：(`+) (.+) \3$/.exec(row);
  if (!entry) invalidFormat();
  const [, , label, , ref] = entry;
  if (!textField(label) || !textField(ref) || renderEvidence({ label, ref }) !== row) {
    invalidFormat();
  }
  return { label, ref };
};

const renderEvidence = ({ label, ref }) => `  - ${codeSpan(label)}：${codeSpan(ref)}`;

const timestamp = (value) => {
  if (typeof value !== 'string') return null;
  const match =
    /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    );
  if (!match) return null;
  const [, day, time, fraction, zone] = match;
  const utc = new Date(`${day}T${time}Z`);
  if (
    Number.isNaN(utc.getTime()) ||
    utc.toISOString().slice(0, 19) !== `${day}T${time}`
  ) {
    return null;
  }
  const seconds = Date.parse(`${day}T${time}${zone}`);
  return Number.isFinite(seconds)
    ? BigInt(seconds) * 1_000_000n + BigInt((fraction ?? '').padEnd(9, '0'))
    : null;
};

const parseDefinition = (body, allowDraft) => {
  const lines = body.split(/\r?\n/).filter((line) => line.trim());
  const objective = lines.shift()?.match(/^目标：(.+)$/)?.[1];
  if (!textField(objective)) invalidFormat();
  const definitions = new Map();
  let current;
  for (const line of lines) {
    const heading = /^## (KR-[1-9][0-9]*) · (.+)$/.exec(line);
    if (heading) {
      const [, krId, title] = heading;
      if (definitions.has(krId) || !textField(title)) invalidFormat();
      current = { title, fields: {} };
      definitions.set(krId, current);
      continue;
    }
    const field = /^- ([^：]+)：(.+)$/.exec(line);
    if (
      !current ||
      !field ||
      !textField(field[2]) ||
      Object.hasOwn(current.fields, field[1])
    ) {
      invalidFormat();
    }
    Object.defineProperty(current.fields, field[1], {
      value: field[2],
      enumerable: true,
    });
  }
  if (!definitions.size && !allowDraft) invalidFormat();

  for (const [id, { title, fields }] of definitions) {
    const type = fields.类型;
    if (type === 'acceptance' && hasFields(fields, '类型', '验收标准')) {
      definitions.set(id, { title, type, acceptanceCriteria: fields.验收标准 });
    } else if (
      type === 'number' &&
      hasFields(fields, '类型', '单位', '基线', '比较', '目标值', '口径') &&
      ['gte', 'lte'].includes(fields.比较) &&
      decimal(fields.基线) &&
      decimal(fields.目标值)
    ) {
      definitions.set(id, {
        title,
        type,
        unit: fields.单位,
        baseline: Number(fields.基线),
        comparison: fields.比较,
        target: Number(fields.目标值),
        measurement: fields.口径,
      });
    } else {
      invalidFormat();
    }
  }
  return { objective, definitions };
};

const displayObservation = (definition, observation) => {
  if (definition.type === 'acceptance') return ACCEPTANCE[observation.status];
  return observation.value === null
    ? INITIAL_RESULT
    : `${decimalText(observation.value)} ${escapeText(definition.unit)}`;
};

const parseObservation = (definition, text) => {
  if (definition.type === 'acceptance') {
    const status = Object.keys(ACCEPTANCE).find((key) => ACCEPTANCE[key] === text);
    if (!status) invalidFormat();
    return { status };
  }
  if (text === INITIAL_RESULT) return { value: null };
  const unitSuffix = ` ${escapeText(definition.unit)}`;
  const value = text.slice(0, -unitSuffix.length);
  if (!text.endsWith(unitSuffix) || !decimal(value)) invalidFormat();
  return { value: Number(value) };
};

const isUnverified = (observation) =>
  observation.value === null || observation.status === 'unverified';

const parseProgress = (body, id, definition) => {
  const [heading, current, change, ...details] = body.split(/\r?\n/).filter(Boolean);
  if (heading !== `### ${id}` || !current?.startsWith('- 当前：')) invalidFormat();
  const observation = parseObservation(definition, current.slice('- 当前：'.length));
  if (isUnverified(observation)) {
    if (
      change !== '- 最近变化：无' ||
      details.join('\n') !== '- 核验时间：无\n- 依据：无'
    ) {
      invalidFormat();
    }
    return {
      ...observation,
      previous: null,
      verifiedAt: null,
      evidence: [],
      explanation: null,
    };
  }
  const [explanationLine, verifiedAtLine, evidenceHeader, ...evidenceRows] = details;
  const changePrefix = '- 最近变化：';
  const changeSuffix = ` → ${displayObservation(definition, observation)}`;
  const verifiedAt = verifiedAtLine?.match(/^- 核验时间：(.+)$/)?.[1];
  const explanation = explanationLine?.match(/^- 说明：(.+)$/)?.[1];
  if (
    !change?.startsWith(changePrefix) ||
    !change.endsWith(changeSuffix) ||
    timestamp(verifiedAt) === null ||
    !explanation ||
    evidenceHeader !== '- 依据：' ||
    !evidenceRows.length
  ) {
    invalidFormat();
  }
  return {
    ...observation,
    previous: parseObservation(
      definition,
      change.slice(changePrefix.length, -changeSuffix.length),
    ),
    verifiedAt,
    evidence: evidenceRows.map(readEvidence),
    explanation: readText(explanation),
  };
};

export const parseReview = (content, { allowDraft = false } = {}) => {
  if (
    typeof content !== 'string' ||
    !content.isWellFormed() ||
    /\r(?!\n)/.test(content) ||
    (content.includes('\r\n') && /(?<!\r)\n/.test(content))
  ) {
    invalidFormat();
  }
  const sections = new Map();
  const human = [];
  let humanOffset = 0;
  let section;
  let foundVersion = false;
  for (const match of content.matchAll(/([^\r\n]*)(\r?\n|$)/g)) {
    const [raw, line, eol] = match;
    if (!/<!--\s*sp-okr:/i.test(line)) continue;
    if (line === VERSION && !foundVersion && !section) {
      human.push(content.slice(humanOffset, match.index));
      humanOffset = match.index + raw.length;
      foundVersion = true;
      continue;
    }
    const marker =
      /^<!-- sp-okr:(definition|progress:KR-[1-9][0-9]*):(start|end) -->$/.exec(line);
    if (!foundVersion || !marker) invalidFormat();
    const [, name, edge] = marker;
    if (edge === 'start') {
      if (
        section ||
        sections.has(name) ||
        (!sections.size && name !== 'definition') ||
        !eol
      ) {
        invalidFormat();
      }
      human.push(content.slice(humanOffset, match.index));
      section = { name, eol, start: match.index + raw.length, markerStart: match.index };
    } else {
      if (section?.name !== name) invalidFormat();
      const body = content.slice(section.start, match.index);
      humanOffset = match.index + raw.length;
      const fullText = content.slice(section.markerStart, humanOffset);
      sections.set(name, {
        ...section,
        end: match.index,
        body,
        fullText,
        markerEnd: humanOffset,
      });
      section = undefined;
    }
  }
  if (section || !sections.has('definition')) invalidFormat();
  human.push(content.slice(humanOffset));
  const definitionSection = sections.get('definition');
  const { objective, definitions } = parseDefinition(definitionSection.body, allowDraft);
  if (sections.size !== definitions.size + 1) invalidFormat();
  const keyResults = [];
  const progressSections = new Map();
  const metrics = {};
  for (const [krId, definition] of definitions) {
    const region = sections.get(`progress:${krId}`);
    if (!region) invalidFormat();
    const { title, ...metric } = definition;
    metrics[krId] = JSON.stringify(metric);
    keyResults.push({
      krId,
      definition,
      progress: parseProgress(region.body, krId, definition),
    });
    progressSections.set(krId, region);
  }
  return {
    objective,
    keyResults,
    humanNotes: human.join(''),
    definitionSection,
    progressSections,
    metrics,
  };
};

const prepareProgress = (entry, keyResult, isManual = false) => {
  const { observation, verifiedAt, evidence, explanation } = entry;
  const { definition, progress } = keyResult;
  const verificationTime = timestamp(verifiedAt);
  const validObservation =
    definition.type === 'number'
      ? hasFields(observation, 'value') && Number.isFinite(observation.value)
      : hasFields(observation, 'status') &&
        ['met', 'not_met'].includes(observation.status);
  if (
    !validObservation ||
    verificationTime === null ||
    !Array.isArray(evidence) ||
    !evidence.length ||
    !evidence.every(
      (r) => hasFields(r, 'label', 'ref') && textField(r.label) && textField(r.ref),
    ) ||
    !textField(explanation)
  ) {
    invalidUpdate();
  }
  if (progress.verifiedAt && verificationTime < timestamp(progress.verifiedAt)) {
    throw new ReviewError('stale_evidence');
  }

  const previous =
    definition.type === 'number'
      ? { value: progress.value }
      : { status: progress.status };
  const sameResult =
    previous.value === observation.value && previous.status === observation.status;
  const evidenceIdentity = ({ label, ref }) => JSON.stringify([label, ref]);
  const existing = new Set(progress.evidence.map(evidenceIdentity));
  if (!isManual && evidence.every((entry) => existing.has(evidenceIdentity(entry)))) {
    if (sameResult) return null;
    throw new ReviewError('new_evidence_required');
  }
  return {
    ...observation,
    previous,
    verifiedAt,
    evidence,
    explanation:
      sameResult && definition.type === 'number'
        ? `数值未变。 ${explanation}`
        : explanation,
  };
};

const renderInitialProgress = (id, eol) =>
  [
    '',
    `### ${id}`,
    '',
    '- 当前：未验证',
    '- 最近变化：无',
    '- 核验时间：无',
    '- 依据：无',
    '',
  ].join(eol);

const renderDefinition = (objective, keyResults, eol) =>
  [
    '',
    `目标：${objective}`,
    ...keyResults.flatMap(({ krId, definition }) => [
      '',
      `## ${krId} · ${definition.title}`,
      '',
      `- 类型：${definition.type}`,
      ...(definition.type === 'number'
        ? [
            `- 单位：${definition.unit}`,
            `- 基线：${decimalText(definition.baseline)}`,
            `- 比较：${definition.comparison}`,
            `- 目标值：${decimalText(definition.target)}`,
            `- 口径：${definition.measurement}`,
          ]
        : [`- 验收标准：${definition.acceptanceCriteria}`]),
    ]),
    '',
  ].join(eol);

const renderInitialSection = (krId, eol) =>
  `<!-- sp-okr:progress:${krId}:start -->${eol}${renderInitialProgress(krId, eol)}<!-- sp-okr:progress:${krId}:end -->${eol}`;

const spliceReview = (content, changes) =>
  changes
    .sort((a, b) => b.start - a.start)
    .reduce(
      (result, { start, end, text }) => result.slice(0, start) + text + result.slice(end),
      content,
    );

/** Replace definitions and the progress bodies whose metric semantically changed. */
export const saveReviewDefinition = (content, objective, keyResults) => {
  const previous = content === null ? null : parseReview(content, { allowDraft: true });
  const eol = previous?.definitionSection.eol ?? '\n';
  const rendered = renderDefinition(objective, keyResults, eol);
  const next = parseDefinition(rendered, true);
  if (!previous) {
    const created = [
      '# 成果回顾',
      '',
      VERSION,
      '<!-- sp-okr:definition:start -->',
      rendered.slice(0, -eol.length),
      '<!-- sp-okr:definition:end -->',
      '',
      '## 当前结果',
      '',
      ...keyResults.map(({ krId }) => renderInitialSection(krId, eol)),
      '## 人工备注',
      '',
    ].join(eol);
    parseReview(created, { allowDraft: true });
    return created;
  }
  if (
    next.objective === previous.objective &&
    JSON.stringify([...next.definitions]) ===
      JSON.stringify(
        previous.keyResults.map(({ krId, definition }) => [krId, definition]),
      )
  )
    return content;

  const changes = [
    {
      start: previous.definitionSection.start,
      end: previous.definitionSection.end,
      text: rendered,
    },
  ];
  const newIds = [...next.definitions.keys()].filter(
    (id) => !previous.progressSections.has(id),
  );
  if (newIds.length) {
    const endOfMarkers = Math.max(
      previous.definitionSection.markerEnd,
      ...[...previous.progressSections.values()].map(({ markerEnd }) => markerEnd),
    );
    const resultsHeading = /^\r?\n## 当前结果\r?\n(?:\r?\n)?/.exec(
      content.slice(endOfMarkers),
    );
    const start = endOfMarkers + (resultsHeading?.[0].length ?? 0);
    changes.push({
      start,
      end: start,
      text: eol + newIds.map((id) => renderInitialSection(id, eol)).join(eol),
    });
  }
  for (const [id, section] of previous.progressSections) {
    const definition = next.definitions.get(id);
    if (!definition) {
      changes.push({ start: section.markerStart, end: section.markerEnd, text: '' });
      continue;
    }
    const { title, ...metric } = definition;
    if (JSON.stringify(metric) !== previous.metrics[id]) {
      changes.push({
        start: section.start,
        end: section.end,
        text: renderInitialProgress(id, eol),
      });
    }
  }
  const candidate = spliceReview(content, changes);
  parseReview(candidate, { allowDraft: true });
  return candidate;
};

const remarksOffset = (content, review) => {
  const endOfMarkers = Math.max(
    review.definitionSection.markerEnd,
    ...[...review.progressSections.values()].map(({ markerEnd }) => markerEnd),
  );
  const heading = /^## 人工备注[ \t]*(?:\r?\n|$)/m.exec(content.slice(endOfMarkers));
  return heading ? endOfMarkers + heading.index + heading[0].length : null;
};

export const readReviewRemarks = (content, review) => {
  const offset = remarksOffset(content, review);
  return offset === null ? '' : content.slice(offset).replace(/^\r?\n/, '');
};

export const saveReviewRemarks = (content, review, remarks) => {
  if (remarks === readReviewRemarks(content, review)) return content;
  const offset = remarksOffset(content, review);
  const eol = review.definitionSection.eol;
  const header =
    offset === null
      ? `${content}${eol}${eol}## 人工备注${eol}`
      : content.slice(0, offset);
  const result = header + eol + remarks.replace(/\r?\n/g, eol);
  parseReview(result, { allowDraft: true });
  return result;
};

export const saveManualProgress = (content, review, krId, entry) => {
  const result = review.keyResults.find((kr) => kr.krId === krId);
  const section = review.progressSections.get(krId);
  if (!result || !section) invalidUpdate();
  const body = entry
    ? renderProgress(
        krId,
        result.definition,
        prepareProgress(entry, result, true),
        section.eol,
      )
    : renderInitialProgress(krId, section.eol);
  const candidate = content.slice(0, section.start) + body + content.slice(section.end);
  parseReview(candidate);
  return candidate;
};

export const resetReviewProgress = (content, review) =>
  spliceReview(
    content,
    [...review.progressSections].map(([id, section]) => ({
      start: section.start,
      end: section.end,
      text: renderInitialProgress(id, section.eol),
    })),
  );

const renderProgress = (krId, definition, progress, eol) => {
  const current = displayObservation(definition, progress);
  return [
    '',
    `### ${krId}`,
    '',
    `- 当前：${current}`,
    `- 最近变化：${displayObservation(definition, progress.previous)} → ${current}`,
    `- 说明：${escapeText(progress.explanation)}`,
    `- 核验时间：${progress.verifiedAt}`,
    '- 依据：',
    ...progress.evidence.map(renderEvidence),
    '',
  ].join(eol);
};

export const replaceProgress = (content, review, updates) => {
  if (!Array.isArray(updates)) invalidUpdate();
  const byId = new Map(review.keyResults.map((kr) => [kr.krId, kr]));
  const seen = new Set();
  const replacements = [];
  for (const entry of updates) {
    if (
      !hasFields(entry, 'krId', 'observation', 'verifiedAt', 'evidence', 'explanation') ||
      typeof entry.krId !== 'string' ||
      !KR_ID.test(entry.krId) ||
      !byId.has(entry.krId) ||
      seen.has(entry.krId)
    ) {
      invalidUpdate();
    }
    const { krId } = entry;
    seen.add(krId);
    const region = review.progressSections.get(krId);
    const keyResult = byId.get(krId);
    const progress = prepareProgress(entry, keyResult);
    if (progress) {
      replacements.push({
        krId,
        region,
        body: renderProgress(krId, keyResult.definition, progress, region.eol),
      });
    }
  }
  const updatedKrIds = replacements.map(({ krId }) => krId);
  let candidate = content;
  for (const { region, body } of replacements.sort(
    (a, b) => b.region.start - a.region.start,
  )) {
    candidate = candidate.slice(0, region.start) + body + candidate.slice(region.end);
  }
  // Restore the old bodies in the candidate and compare the entire original.
  // This covers markers, line endings, human text and unrequested regions.
  const parsedCandidate = parseReview(candidate);
  let restored = candidate;
  for (const { krId, region } of replacements) {
    const { start, end } = parsedCandidate.progressSections.get(krId);
    restored = restored.slice(0, start) + region.body + restored.slice(end);
  }
  if (restored !== content) invalidFormat();
  return { candidate, updatedKrIds };
};
