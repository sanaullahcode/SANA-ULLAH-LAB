import { jsPDF } from 'jspdf';
import type { AnalysisRecord, ChainOfCustodyEvent, EvidenceItem, InvestigationCase } from '../types/forensics';

export function exportStructuredJsonReport(params: {
  investigationCase?: InvestigationCase;
  evidence: EvidenceItem;
  analyses: AnalysisRecord[];
  custodyEvents: ChainOfCustodyEvent[];
}): void {
  const payload = {
    reportGeneratedAt: new Date().toISOString(),
    platform: 'TruthLens AI — Digital Media Forensics Platform',
    epistemicNotice:
      'Probabilistic forensic assessments are calibrated baseline estimates with explicit uncertainty margins and never constitute 100% proof. Cryptographic SHA-256 hashes verify byte integrity since vault ingestion, not real-world event authenticity.',
    case: params.investigationCase ?? null,
    evidence: params.evidence,
    analyses: params.analyses,
    chainOfCustody: params.custodyEvents,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${params.evidence.evidenceCode}_forensic_report.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportPdfForensicReport(params: {
  investigationCase?: InvestigationCase;
  evidence: EvidenceItem;
  analyses: AnalysisRecord[];
  custodyEvents: ChainOfCustodyEvent[];
}): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  let y = 48;
  const maxWidth = 500;

  const addLine = (text: unknown, fontSize = 10, bold = false) => {
    const safeText = String(text ?? '');
    if (y > 760) {
      doc.addPage();
      y = 48;
    }
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const wrapped = doc.splitTextToSize(safeText, maxWidth);
    doc.text(wrapped, 48, y);
    y += wrapped.length * (fontSize + 4) + 4;
  };

  addLine('TRUTHLENS AI — DIGITAL MEDIA FORENSIC REPORT', 15, true);
  addLine(`Generated: ${new Date().toISOString()}`, 9);
  y += 6;

  addLine('1. EPISTEMIC & CRYPTOGRAPHIC POLICY', 11, true);
  addLine(
    'Probabilistic forensic outputs never establish 100% authenticity or manipulation certainty. SHA-256 cryptographic hashing confirms byte integrity since evidence vault ingestion and does not verify the authenticity of depicted events.',
    9
  );
  y += 6;

  const ev = params.evidence;
  addLine('2. CASE & EVIDENCE IDENTIFICATION', 11, true);
  addLine(
    `Case: ${params.investigationCase ? `${params.investigationCase.caseCode ?? ''} — ${params.investigationCase.title ?? ''}` : ev.caseId ?? ''}`,
    10
  );
  addLine(`Evidence ID: ${ev.evidenceCode ?? ''} (${ev.evidenceId ?? ''})`, 10);
  addLine(`Original Filename: ${ev.originalFilename ?? 'unknown'}`, 10);
  addLine(
    `Media Type / MIME: ${ev.mediaType ?? 'unknown'} (${ev.mimeType ?? 'application/octet-stream'}) • ${ev.byteSize ?? 0} bytes`,
    10
  );
  addLine(`SHA-256 Digest: ${ev.sha256Hash ?? 'unavailable'}`, 9);
  if (ev.perceptualHash) {
    addLine(`Perceptual dHash: ${ev.perceptualHash}`, 9);
  }
  addLine(`Vault Integrity Status: ${String(ev.integrityStatus ?? 'verified').toUpperCase()}`, 10);
  y += 6;

  const safeAnalyses = Array.isArray(params.analyses) ? params.analyses : [];
  addLine('3. FORENSIC ANALYSIS ASSESSMENTS', 11, true);
  if (safeAnalyses.length === 0) {
    addLine('No completed automated forensic analyses recorded for this evidence item.', 10);
  } else {
    safeAnalyses.forEach((a, idx) => {
      addLine(
        `Run #${idx + 1}: ${String(a?.engineModule ?? 'forensic').toUpperCase()} | Model: ${a?.modelVersion ?? 'baseline'} (${a?.modelStatus ?? 'baseline'})`,
        10,
        true
      );
      addLine(
        `Calibrated Manipulation Risk: ${(Number(a?.authenticityScore ?? 0) * 100).toFixed(1)}% ± ${(Number(a?.uncertaintyMargin ?? 0) * 100).toFixed(1)}% | Confidence: ${(Number(a?.calibratedConfidence ?? 0) * 100).toFixed(1)}% | Classification: ${String(a?.verdictLabel ?? 'inconclusive').toUpperCase()}`,
        9
      );
      if (a?.summary) addLine(`Summary: ${a.summary}`, 9);
      addLine(`Limitations: ${a?.limitations ?? 'Standard calibrated baseline limitations apply.'}`, 9);
      y += 4;
    });
  }
  y += 6;

  const safeCustody = Array.isArray(params.custodyEvents) ? params.custodyEvents : [];
  addLine('4. CHAIN-OF-CUSTODY AUDIT TRAIL', 11, true);
  if (safeCustody.length === 0) {
    addLine('No custody events recorded.', 9);
  } else {
    safeCustody.forEach((evt) => {
      const shaShort = String(evt?.sha256AtEvent ?? 'unavailable').slice(0, 16);
      addLine(`[${evt?.action ?? 'EVENT'}] ${evt?.details ?? ''} (SHA: ${shaShort}...)`, 9);
    });
  }

  doc.save(`${ev.evidenceCode ?? 'evidence'}_forensic_report.pdf`);
}
