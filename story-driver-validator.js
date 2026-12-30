/**
 * @file mobilyze-lite-moonlit/story-driver-validator.js
 * @description Pure, deterministic helpers for MLM Module 14 (Story Driver: Fixed Reply Queue
 *              & Lightweight Zero-API Story Objective Injection):
 *              1. Multi-floor batch splitting (`---` separator)
 *              2. Transport error classification (502 / 503 / 429 / socket hang up / Abort)
 *              3. 6-gate assistant reply quality validator calibrated against real long-form
 *                 Sigea / FastIO / <content>/<hidden> replies and Luker finish_reason metadata
 *              4. Zero-API Objective context prompt builder for ctx.setExtensionPrompt()
 */

'use strict';

const THINK_TAG_NAMES = Object.freeze([
    'think',
    'thought',
    'thinking',
    'antThinking',
    'cot',
    'thinking_process',
]);

// Note: Intentionally excludes <hidden> because real Sigea/FastIO outputs often use
// unclosed or asymmetric <hidden> markers inside valid 15k–28k-char replies.
const DEFAULT_PAIRED_TAGS = Object.freeze([
    'content',
    'status',
    'StatusBlock',
    'UpdateVariable',
    'update_variable',
    'summary',
    'details',
]);

const TRUNCATED_FINISH_REASONS = new Set([
    'length',
    'max_tokens',
    'max_output_tokens',
    'model_length',
]);

const ERROR_FINISH_REASONS = new Set([
    'error',
    'network_error',
    'safety',
    'recitation',
    'blocklist',
    'prohibited_content',
    'spii',
    'content_filter',
    'malformed_function_call',
]);

const HTML_ERROR_PAGE_RE = /^\s*<!DOCTYPE\s+html\b|<title>\s*(?:500|502|503|504|520|522|524|429|403|Error)\b|Cloudflare\s+Ray\s+ID/i;
const HEAD_ERROR_BANNER_RE = /^\s*(?:\[?\s*(?:API\s+|Proxy\s+|Upstream\s+|Gateway\s+)?Error\s*[\]:\-]|Error:\s*(?:500|502|503|504|429|403|401|timeout|upstream|fetch|network)|upstream\s+connect\s+error\b)/i;
const SHORT_BODY_GATEWAY_ERROR_RE = /\b(?:502\s+Bad\s+Gateway|503\s+Service\s+Unavailable|504\s+Gateway\s+Time-?out|524\s+A\s+timeout\s+occurred|429\s+Too\s+Many\s+Requests|upstream\s+connect\s+error|This\s+model\s+is\s+currently\s+experiencing\s+high\s+demand|The\s+service\s+is\s+currently\s+unavailable|socket\s+hang\s+up|PROTOCOL_ERROR|Playground\s+Executor\b.*(?:error|timeout|failed|断开|超时|失败)|(?:RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|UNAVAILABLE)\b)/i;

const DANGLING_TAIL_CHARS = new Set([
    '，', ',', '、', '（', '(', '【', '[', '{', '《', '“', '「', '『', '‘',
]);

const VALID_TERMINAL_CHAR_RE = /[。？\uFF01….”’」』》）】〕~～—─.?!'"\)\]\}>\*_`;；:：♪♡♥%％]/u;

const FASTIO_HEADER_LINE_RE = /^\s*\[(?:FastIO|Output|System|Checksum|Decrypt|Node)[^\]]*\]\s*$/gim;

function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Splits a multi-floor batch string by a standalone separator line (default `---`).
 * @param {string} rawText
 * @param {string} [separator='---']
 * @returns {string[]}
 */
export function splitBatchFloors(rawText, separator = '---') {
    const text = String(rawText || '').replace(/\r\n/g, '\n');
    const sep = String(separator || '---').trim() || '---';
    const lineRe = new RegExp(`^\\s*${escapeRegExp(sep)}\\s*$`, 'm');
    if (!lineRe.test(text)) {
        const single = text.trim();
        return single ? [single] : [];
    }
    const splitRe = new RegExp(`(?:^|\\n)\\s*${escapeRegExp(sep)}\\s*(?:\\n|$)`, 'g');
    return text
        .split(splitRe)
        .map(chunk => chunk.trim())
        .filter(Boolean);
}

/**
 * Checks whether a draft contains 2 or more floors separated by the batch separator line.
 * @param {string} rawText
 * @param {string} [separator='---']
 * @returns {boolean}
 */
export function hasMultiFloorSeparator(rawText, separator = '---') {
    return splitBatchFloors(rawText, separator).length >= 2;
}

/**
 * Classifies an exception thrown by sendTextareaMessage() / generate() during a queue run.
 * Distinguishes user aborts, retryable upstream/network errors (502/503/429/socket hang up),
 * and non-retryable auth/client errors (401/403 invalid key).
 *
 * @param {unknown} err
 * @returns {{ retryable: boolean, aborted: boolean, label: string }}
 */
export function classifyTransportError(err) {
    const rawMsg = String(err?.message || err || '').trim();
    const name = String(err?.name || '');

    if (
        name === 'AbortError'
        || /\b(?:generation\s+was\s+aborted|aborted\s+by\s+user|user\s+aborted)\b/i.test(rawMsg)
    ) {
        return { retryable: false, aborted: true, label: '已手动中止生成' };
    }

    const statusMatch = rawMsg.match(/\b(?:status|HTTP)\s*[:=]?\s*(\d{3})\b/i);
    const statusCode = statusMatch ? Number(statusMatch[1]) : 0;

    if (statusCode === 401 || statusCode === 403) {
        return {
            retryable: false,
            aborted: false,
            label: `接口鉴权或权限拒绝 (HTTP ${statusCode})`,
        };
    }

    if (
        statusCode === 408
        || statusCode === 429
        || (statusCode >= 500 && statusCode <= 599)
    ) {
        const hint = /high\s+demand|overloaded/i.test(rawMsg)
            ? `HTTP ${statusCode} 高负载`
            : `HTTP ${statusCode} 上游异常`;
        return { retryable: true, aborted: false, label: hint };
    }

    if (
        /\b(?:socket\s+hang\s+up|ECONNRESET|ETIMEDOUT|ECONNREFUSED|PROTOCOL_ERROR|network\s+error|failed\s+to\s+fetch|load\s+failed|timeout|timed\s*out|high\s+demand|unavailable|overloaded|stream\s+was\s+reset|bad\s+gateway)\b/i.test(rawMsg)
    ) {
        return {
            retryable: true,
            aborted: false,
            label: rawMsg.length > 72 ? `${rawMsg.slice(0, 72)}…` : (rawMsg || '网络或上游连接中断'),
        };
    }

    // Default unknown fetch/runtime failure inside generation: allow retry unless clearly fatal TypeError
    if (/TypeError|ReferenceError|SyntaxError/i.test(name)) {
        return {
            retryable: false,
            aborted: false,
            label: rawMsg || `${name}: 宿主调用异常`,
        };
    }

    return {
        retryable: true,
        aborted: false,
        label: rawMsg ? (rawMsg.length > 72 ? `${rawMsg.slice(0, 72)}…` : rawMsg) : '生成请求异常中断',
    };
}

function checkAndStripThinking(rawMes, customPrefix = '', customSuffix = '') {
    let text = String(rawMes || '');
    let hadInlineThinking = false;

    for (const tag of THINK_TAG_NAMES) {
        const openRe = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
        const closeRe = new RegExp(`<\\/${tag}\\s*>`, 'gi');
        const opens = (text.match(openRe) || []).length;
        const closes = (text.match(closeRe) || []).length;
        if (opens > closes) {
            return {
                unclosed: true,
                unclosedTag: `<${tag}>`,
                hadInlineThinking: true,
                stripped: '',
            };
        }
        if (opens > 0) {
            hadInlineThinking = true;
            const blockRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
            text = text.replace(blockRe, '');
        }
    }

    const pfx = String(customPrefix || '').trim();
    const sfx = String(customSuffix || '').trim();
    if (pfx && sfx && pfx !== sfx && text.includes(pfx)) {
        const pRe = new RegExp(escapeRegExp(pfx), 'g');
        const sRe = new RegExp(escapeRegExp(sfx), 'g');
        const pCount = (text.match(pRe) || []).length;
        const sCount = (text.match(sRe) || []).length;
        if (pCount > sCount) {
            return {
                unclosed: true,
                unclosedTag: pfx,
                hadInlineThinking: true,
                stripped: '',
            };
        }
        const customBlockRe = new RegExp(`${escapeRegExp(pfx)}[\\s\\S]*?${escapeRegExp(sfx)}`, 'g');
        text = text.replace(customBlockRe, '');
        hadInlineThinking = true;
    }

    text = text
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '');

    return {
        unclosed: false,
        unclosedTag: null,
        hadInlineThinking,
        stripped: text,
    };
}

function countVisibleNarrativeChars(bodyText) {
    const withoutMeta = String(bodyText || '')
        .replace(FASTIO_HEADER_LINE_RE, '')
        .replace(/<(?:StatusBlock|UpdateVariable|update_variable)\b[^>]*>[\s\S]*?<\/(?:StatusBlock|UpdateVariable|update_variable)\s*>/gi, '')
        .replace(/<\/?[A-Za-z][\w:-]*(?:\s+[^>]*)?>/g, '')
        .replace(/\s+/g, '');
    return Array.from(withoutMeta).length;
}

function extractNarrativeForTailCheck(bodyText) {
    let s = String(bodyText || '').trim();
    let prev = '';
    while (s !== prev) {
        prev = s;
        s = s
            .replace(/<(?:StatusBlock|status|UpdateVariable|update_variable|details|summary|choices|route|ooc)\b[^>]*>[\s\S]*?<\/(?:StatusBlock|status|UpdateVariable|update_variable|details|summary|choices|route|ooc)\s*>\s*$/i, '')
            .replace(/(?:<\/[A-Za-z][\w:-]*\s*>\s*)+$/, '')
            .replace(/(?:\n\s*(?:---|___|\*\*\*)\s*)+$/, '')
            .trim();
    }
    return s;
}

function hasUnclosedTailQuote(narrative) {
    const paragraphs = String(narrative || '').split(/\n\s*\n/).filter(Boolean);
    if (paragraphs.length === 0) return false;
    const lastPara = paragraphs[paragraphs.length - 1];
    const pairs = [
        ['“', '”'],
        ['「', '」'],
        ['『', '』'],
    ];
    for (const [openQ, closeQ] of pairs) {
        const opens = lastPara.split(openQ).length - 1;
        const closes = lastPara.split(closeQ).length - 1;
        if (opens > closes) return true;
    }
    return false;
}

/**
 * Runs the calibrated 6-gate assistant reply quality validator.
 *
 * @param {object} input
 * @param {Array<object>} input.chat
 * @param {number} input.userMessageIndex
 * @param {boolean} [input.abortedByUser=false]
 * @param {string} [input.streamFinishReason='']
 * @param {string} [input.reasoningPrefix='']
 * @param {string} [input.reasoningSuffix='']
 * @param {object} [options={}]
 * @returns {{
 *   ok: boolean,
 *   code: string,
 *   reason: string,
 *   retryable: boolean,
 *   hasBadAssistantFloor: boolean,
 *   assistantMessageIndex: number,
 *   effectiveChars: number
 * }}
 */
export function validateAssistantReply(input, options = {}) {
    const {
        chat = [],
        userMessageIndex = -1,
        abortedByUser = false,
        streamFinishReason = '',
        reasoningPrefix = '',
        reasoningSuffix = '',
    } = input || {};

    const {
        minBodyChars = 80,
        checkFinishReason = true,
        checkPairedTags = true,
        checkTailPunctuation = true,
        checkErrorPatterns = true,
        requiredEndMarker = '',
        customErrorKeywords = '',
        customPairedTags = '',
    } = options;

    if (abortedByUser) {
        return {
            ok: false,
            code: 'aborted_by_user',
            reason: '已手动停止生成',
            retryable: false,
            hasBadAssistantFloor: false,
            assistantMessageIndex: -1,
            effectiveChars: 0,
        };
    }

    if (!Array.isArray(chat) || chat.length === 0) {
        return {
            ok: false,
            code: 'no_assistant_floor',
            reason: '聊天记录为空，未生成回复',
            retryable: true,
            hasBadAssistantFloor: false,
            assistantMessageIndex: -1,
            effectiveChars: 0,
        };
    }

    const lastIdx = chat.length - 1;
    const lastMsg = chat[lastIdx];

    if (!lastMsg || lastMsg.is_user || lastMsg.is_system || (userMessageIndex >= 0 && lastIdx <= userMessageIndex)) {
        return {
            ok: false,
            code: 'no_assistant_floor',
            reason: '未产出 AI 回复楼层（可能遭遇 502/503 或上游断连）',
            retryable: true,
            hasBadAssistantFloor: false,
            assistantMessageIndex: -1,
            effectiveChars: 0,
        };
    }

    const rawMes = String(lastMsg.mes ?? '');
    const extraReasoning = String(lastMsg?.extra?.reasoning ?? '').trim();

    if (rawMes.trim() === '...') {
        return {
            ok: false,
            code: 'placeholder_only',
            reason: '流式传输在首字落盘前中断（仅残留占位符 ...）',
            retryable: true,
            hasBadAssistantFloor: true,
            assistantMessageIndex: lastIdx,
            effectiveChars: 0,
        };
    }

    // Gate 2: Underlying finish_reason check
    const resolvedFinishReason = String(lastMsg?.extra?.finish_reason || streamFinishReason || '').trim().toLowerCase();
    if (checkFinishReason && resolvedFinishReason) {
        if (TRUNCATED_FINISH_REASONS.has(resolvedFinishReason)) {
            return {
                ok: false,
                code: 'finish_reason_length',
                reason: `输出触达最大长度上限被截断 (finish_reason: ${resolvedFinishReason})`,
                retryable: true,
                hasBadAssistantFloor: true,
                assistantMessageIndex: lastIdx,
                effectiveChars: 0,
            };
        }
        if (ERROR_FINISH_REASONS.has(resolvedFinishReason)) {
            return {
                ok: false,
                code: 'finish_reason_error',
                reason: `接口返回异常或拦截终止 (finish_reason: ${resolvedFinishReason})`,
                retryable: true,
                hasBadAssistantFloor: true,
                assistantMessageIndex: lastIdx,
                effectiveChars: 0,
            };
        }
    }

    // Gate 3: Thinking tag closure & body extraction
    const thinkResult = checkAndStripThinking(rawMes, reasoningPrefix, reasoningSuffix);
    if (thinkResult.unclosed) {
        return {
            ok: false,
            code: 'unclosed_thinking_tag',
            reason: `思维链标签 ${thinkResult.unclosedTag} 未闭合，在思考阶段超时或断流`,
            retryable: true,
            hasBadAssistantFloor: true,
            assistantMessageIndex: lastIdx,
            effectiveChars: 0,
        };
    }

    const cleanBody = thinkResult.stripped.trim();
    if (!cleanBody) {
        if (extraReasoning.length > 0 || thinkResult.hadInlineThinking) {
            return {
                ok: false,
                code: 'reasoning_only',
                reason: `仅输出了思维链${extraReasoning.length ? `（${extraReasoning.length} 字）` : ''}，正文完全为空`,
                retryable: true,
                hasBadAssistantFloor: true,
                assistantMessageIndex: lastIdx,
                effectiveChars: 0,
            };
        }
        return {
            ok: false,
            code: 'empty_reply',
            reason: '空回复（无有效正文内容）',
            retryable: true,
            hasBadAssistantFloor: true,
            assistantMessageIndex: lastIdx,
            effectiveChars: 0,
        };
    }

    const effectiveChars = countVisibleNarrativeChars(cleanBody);

    // Gate 4: Proxy / Gateway error text disguised as normal reply
    if (checkErrorPatterns) {
        if (HTML_ERROR_PAGE_RE.test(cleanBody)) {
            return {
                ok: false,
                code: 'error_text_detected',
                reason: '检测到网关 HTML 错误页（502/503/Cloudflare）混入正文',
                retryable: true,
                hasBadAssistantFloor: true,
                assistantMessageIndex: lastIdx,
                effectiveChars,
            };
        }
        if (HEAD_ERROR_BANNER_RE.test(cleanBody) || (effectiveChars < 450 && SHORT_BODY_GATEWAY_ERROR_RE.test(cleanBody))) {
            return {
                ok: false,
                code: 'error_text_detected',
                reason: '检测到反代或接口报错提示文本被当成回复输出',
                retryable: true,
                hasBadAssistantFloor: true,
                assistantMessageIndex: lastIdx,
                effectiveChars,
            };
        }
        const extraKeywords = String(customErrorKeywords || '')
            .split(/[,，\n]/)
            .map(s => s.trim())
            .filter(Boolean);
        for (const kw of extraKeywords) {
            if (cleanBody.includes(kw)) {
                return {
                    ok: false,
                    code: 'custom_error_keyword',
                    reason: `命中自定义报错黑名单词：「${kw}」`,
                    retryable: true,
                    hasBadAssistantFloor: true,
                    assistantMessageIndex: lastIdx,
                    effectiveChars,
                };
            }
        }
    }

    // Gate 5: Paired structure tags, code fences & required end marker
    if (checkPairedTags) {
        const fenceMatches = cleanBody.match(/```/g);
        if (fenceMatches && fenceMatches.length % 2 !== 0) {
            return {
                ok: false,
                code: 'unclosed_code_fence',
                reason: '代码块 ``` 未闭合，疑似流式传输中途截断',
                retryable: true,
                hasBadAssistantFloor: true,
                assistantMessageIndex: lastIdx,
                effectiveChars,
            };
        }

        const bodyOutsideFences = cleanBody.replace(/```[\s\S]*?```/g, '');
        const extraTags = String(customPairedTags || '')
            .split(/[,，\s]+/)
            .map(s => s.replace(/^<|>$|\//g, '').trim())
            .filter(Boolean);
        const tagsToCheck = [...new Set([...DEFAULT_PAIRED_TAGS, ...extraTags])];

        for (const tag of tagsToCheck) {
            const openRe = new RegExp(`<${escapeRegExp(tag)}\\b(?![^>]*\\/>)[^>]*>`, 'gi');
            const closeRe = new RegExp(`<\\/${escapeRegExp(tag)}\\s*>`, 'gi');
            const opens = (bodyOutsideFences.match(openRe) || []).length;
            const closes = (bodyOutsideFences.match(closeRe) || []).length;
            if (opens > closes) {
                return {
                    ok: false,
                    code: 'unclosed_xml_tag',
                    reason: `结构标签 <${tag}> 未闭合（开 ${opens} / 闭 ${closes}），疑似超时半截断`,
                    retryable: true,
                    hasBadAssistantFloor: true,
                    assistantMessageIndex: lastIdx,
                    effectiveChars,
                };
            }
        }
    }

    const marker = String(requiredEndMarker || '').trim();
    if (marker && !cleanBody.includes(marker)) {
        return {
            ok: false,
            code: 'missing_required_marker',
            reason: `未检测到必含收尾标记「${marker}」，疑似未写完截断`,
            retryable: true,
            hasBadAssistantFloor: true,
            assistantMessageIndex: lastIdx,
            effectiveChars,
        };
    }

    // Minimum effective body length check
    const minRequired = Math.max(1, Number(minBodyChars) || 1);
    if (effectiveChars < minRequired) {
        return {
            ok: false,
            code: 'too_short',
            reason: `剥离思维链与元数据后有效正文过短（${effectiveChars} 字 < 最低要求 ${minRequired} 字）`,
            retryable: true,
            hasBadAssistantFloor: true,
            assistantMessageIndex: lastIdx,
            effectiveChars,
        };
    }

    // Gate 6: Tail completeness / terminal punctuation check
    if (checkTailPunctuation) {
        const narrative = extractNarrativeForTailCheck(cleanBody);
        if (narrative.length > 0) {
            if (hasUnclosedTailQuote(narrative)) {
                return {
                    ok: false,
                    code: 'unclosed_quote_tail',
                    reason: '末尾段落对话引号未闭合，疑似在台词中途被截断',
                    retryable: true,
                    hasBadAssistantFloor: true,
                    assistantMessageIndex: lastIdx,
                    effectiveChars,
                };
            }
            const chars = Array.from(narrative);
            const lastChar = chars[chars.length - 1];
            if (DANGLING_TAIL_CHARS.has(lastChar)) {
                return {
                    ok: false,
                    code: 'dangling_tail_punct',
                    reason: `正文以未完句符号「${lastChar}」戛然而止，疑似流式断流`,
                    retryable: true,
                    hasBadAssistantFloor: true,
                    assistantMessageIndex: lastIdx,
                    effectiveChars,
                };
            }
            if (!VALID_TERMINAL_CHAR_RE.test(lastChar)) {
                return {
                    ok: false,
                    code: 'missing_tail_punct',
                    reason: `正文末尾未正常完句（末字：「${lastChar}」），疑似超时半截断`,
                    retryable: true,
                    hasBadAssistantFloor: true,
                    assistantMessageIndex: lastIdx,
                    effectiveChars,
                };
            }
        }
    }

    return {
        ok: true,
        code: 'ok',
        reason: '质检通过',
        retryable: false,
        hasBadAssistantFloor: false,
        assistantMessageIndex: lastIdx,
        effectiveChars,
    };
}

/**
 * Builds the zero-API lightweight Story Objective injection prompt block
 * passed into SillyTavern's `ctx.setExtensionPrompt()`.
 *
 * Returns an empty string when disabled or when no title/notes/stages exist,
 * ensuring zero prompt pollution when unused.
 *
 * @param {object} objState
 * @returns {string}
 */
export function buildObjectiveInjectionPrompt(objState) {
    if (!objState || !objState.enabled) return '';

    const title = String(objState.title || '').trim();
    const notes = String(objState.notes || '').trim();
    const rawStages = Array.isArray(objState.stages) ? objState.stages : [];
    const stages = rawStages
        .map(st => ({ text: String(st?.text || '').trim(), done: Boolean(st?.done) }))
        .filter(st => st.text.length > 0);

    if (!title && !notes && stages.length === 0) return '';

    const lines = ['[剧情目标推进指引 / Story Objective]'];
    if (title) {
        lines.push(`当前总目标：${title}`);
    }

    if (stages.length > 0) {
        const completed = stages.filter(st => st.done);
        const pending = stages.filter(st => !st.done);
        if (completed.length > 0) {
            lines.push(`已完成阶段（${completed.length}/${stages.length}）：${completed.map(s => s.text).join(' → ')}`);
        }
        if (pending.length > 0) {
            lines.push(`当前正推进阶段：${pending[0].text}`);
            if (pending.length > 1) {
                const nextList = pending.slice(1, 4).map(s => s.text).join(' → ');
                lines.push(`后续待展开：${nextList}`);
            }
        } else {
            lines.push('全部预设阶段已完成，请自然收束本段剧情。');
        }
    }

    if (notes) {
        lines.push(`节奏与边界补充：${notes}`);
    }

    lines.push('请在自然叙事中稳步朝当前阶段目标推进，保持角色逻辑与节奏连贯，不要在正文中暴露本指引。');
    return lines.join('\n');
}
