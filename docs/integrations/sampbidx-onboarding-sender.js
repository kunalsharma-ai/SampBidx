'use strict';
/**
 * Sends a signed copy of a finished onboarding submission to SampBidX. Node.js 18 or later, no dependencies.
 * Set SAMPBIDX_ONBOARDING_URL and SAMPBIDX_ONBOARDING_SECRET from the connection in SampBidX.
 * A failure is reported to `log` and never thrown, so it cannot block the person filling in the form.
 *
 *   const { sendToSampBidX } = require('./sampbidx-onboarding-sender');
 *   sendToSampBidX(submission);   // after the other deliveries; do not wait for it before answering the visitor
 */
const crypto = require('node:crypto');

const WAIT_MS = [5_000, 30_000, 120_000];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A file for `files[]`. Above 15 MB only its name, size and checksum are sent; SampBidX lists it as not received. */
function fileEntry(field, name, type, buffer) {
  const entry = { field, name, type, size: buffer.length, sha256: crypto.createHash('sha256').update(buffer).digest('hex') };
  return buffer.length > 15 * 1024 * 1024 ? entry : { ...entry, data: buffer.toString('base64') };
}

async function sendToSampBidX(submission, { url = process.env.SAMPBIDX_ONBOARDING_URL, secret = process.env.SAMPBIDX_ONBOARDING_SECRET, log = console.error, waits = WAIT_MS } = {}) {
  if (!url || !secret) return null; // not connected
  const body = JSON.stringify(submission);
  for (let attempt = 0; ; attempt++) {
    let problem;
    try {
      const t = Math.floor(Date.now() / 1000); // a new signature for every attempt
      const v1 = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'X-FR-Onboarding-Signature': `t=${t},v1=${v1}` }, body, signal: AbortSignal.timeout(60_000) });
      const answer = await res.json().catch(() => ({}));
      if (res.ok) return answer;
      problem = `${res.status} ${answer.message ?? ''}`.trim();
      if (res.status !== 429 && res.status < 500) { log(`SampBidX refused ${submission.ref}: ${problem}`); return null; } // sending again would not help
    } catch (e) { problem = e.message; }
    if (attempt >= waits.length) { log(`SampBidX could not be reached for ${submission.ref}: ${problem}`); return null; }
    await pause(waits[attempt]);
  }
}

module.exports = { sendToSampBidX, fileEntry };
