const {
  Document,
  Packer,
  Paragraph,
  HeadingLevel,
  TextRun,
  AlignmentType,
  BorderStyle,
} = require('docx');

exports.generateReport = async (scan, user) => {
  const verdictColor = getVerdictColor(scan.verdict);
  const verdictLabel = scan.verdict.toUpperCase();

  const children = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: 'SENTINEL AI', bold: true, size: 56, color: '06b6d4' })],
      spacing: { after: 100 },
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: 'Forensic Detection Report', size: 26, color: '666666' })],
      spacing: { after: 400 },
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: `Case ID: ${scan.caseId || 'N/A'}`, bold: true, size: 24 })],
      spacing: { after: 400 },
    }),

    sectionHeader('1. Case Information'),
    infoRow('Case ID', scan.caseId || 'N/A'),
    infoRow('Report Generated', new Date().toLocaleString('en-GB')),
    infoRow('Analyst Name', user.name || 'Unknown'),
    infoRow('Analyst Email', user.email || 'Unknown'),
    infoRow('Organization', user.organization || 'Not specified'),
    spacer(),

    sectionHeader('2. Detection Result'),
    new Paragraph({
      children: [
        new TextRun({ text: 'Verdict: ', bold: true, size: 24 }),
        new TextRun({ text: verdictLabel, bold: true, size: 24, color: verdictColor }),
      ],
      spacing: { after: 200 },
    }),
    infoRow('Confidence', `${scan.confidence}%`),
    infoRow('Scan Type', scan.scanType.toUpperCase()),
    infoRow('File Type', scan.fileType),
    infoRow('File Size', `${((scan.fileSize || 0) / 1024 / 1024).toFixed(2)} MB`),
    spacer(),

    sectionHeader('3. Forensic Evidence'),
    new Paragraph({
      children: [new TextRun({ text: 'SHA-256 File Hash: ', bold: true })],
    }),
    new Paragraph({
      children: [new TextRun({ text: scan.fileHash || 'Not available', font: 'Courier New', size: 20 })],
      spacing: { after: 200 },
    }),
    infoRow('Intake Timestamp', new Date(scan.createdAt).toISOString()),
    infoRow('Completed Timestamp', scan.completedAt ? new Date(scan.completedAt).toISOString() : 'In progress'),
    spacer(),

    sectionHeader('4. Analysis Summary'),
  ];

  const details = scan.details || {};
  const emailThreatScore = details.score ?? details.riskScore;
  const emailUrlCount = details.urls_analyzed ?? details.urlsAnalyzed;
  const emailMaliciousLinks = details.urlResults || details.maliciousLinks || [];
  const emailAttachments = details.dangerousAttachments || details.attachments || [];

  if (scan.scanType === 'phishing' || scan.scanType === 'email') {
    if (emailThreatScore !== undefined) children.push(infoRow('Threat Score', `${emailThreatScore}/100`));
    if (emailUrlCount !== undefined) children.push(infoRow('URLs Extracted', emailUrlCount));
    if (details.sender?.domain) {
      const senderText = { passed: 'Confirmed', failed: 'Failed (address may be faked)', unproven: 'Not proven' }[details.sender.status] || 'Not checked';
      children.push(infoRow('Sender Domain', details.sender.domain));
      children.push(infoRow('Sender Check', senderText));
    }

    if (details.threatTypes && details.threatTypes.length > 0) {
      children.push(spacer());
      children.push(new Paragraph({ children: [new TextRun({ text: 'Detected Threats:', bold: true, size: 22 })], spacing: { before: 200, after: 100 } }));
      details.threatTypes.forEach((threat) => {
        children.push(new Paragraph({ children: [new TextRun({ text: `  • ${threat}`, size: 20 })], spacing: { after: 60 } }));
      });
    }

    if (emailMaliciousLinks.length > 0) {
      children.push(spacer());
      children.push(new Paragraph({ children: [new TextRun({ text: 'Links Flagged:', bold: true, size: 22 })], spacing: { before: 200, after: 100 } }));
      emailMaliciousLinks.forEach((u) => {
        const label = u.verdict ? u.verdict.toUpperCase() : `${u.score ?? ''}%`;
        children.push(new Paragraph({ children: [new TextRun({ text: `  • ${u.url} [${label}]`, font: 'Courier New', size: 20 })], spacing: { after: 60 } }));
      });
    }

    if (emailAttachments.length > 0) {
      children.push(spacer());
      children.push(new Paragraph({ children: [new TextRun({ text: 'Dangerous Attachments:', bold: true, size: 22, color: 'DC2626' })], spacing: { before: 200, after: 100 } }));
      emailAttachments.forEach((a) => {
        children.push(new Paragraph({ children: [new TextRun({ text: `  • ${a}`, font: 'Courier New', size: 20, color: 'DC2626' })], spacing: { after: 60 } }));
      });
    }
  } else if (scan.scanType === 'url') {
    if (details.domain) children.push(infoRow('Domain Scanned', details.domain));
    if (details.score !== undefined) children.push(infoRow('Risk Score', `${details.score}/100`));
    if (details.mlScore !== undefined) children.push(infoRow('ML Model Score', `${details.mlScore}%`));
    if (details.heuristicScore !== undefined) children.push(infoRow('Heuristic Score', `${details.heuristicScore}%`));

    if (details.threatTypes && details.threatTypes.length > 0) {
      children.push(spacer());
      children.push(new Paragraph({ children: [new TextRun({ text: 'Threat Indicators:', bold: true, size: 22 })], spacing: { before: 200, after: 100 } }));
      details.threatTypes.forEach((threat) => {
        children.push(new Paragraph({ children: [new TextRun({ text: `  • ${threat}`, size: 20 })], spacing: { after: 60 } }));
      });
    }
  } else if (scan.scanType === 'voice' || scan.scanType === 'voice_clone') {
    if (details.fakeScore !== undefined) children.push(infoRow('Synthetic Score', `${details.fakeScore}%`));
    if (details.realScore !== undefined) children.push(infoRow('Authentic Score', `${details.realScore}%`));

    if (details.modelBreakdown && details.modelBreakdown.length > 0) {
      children.push(spacer());
      children.push(new Paragraph({ children: [new TextRun({ text: 'Audio Model Breakdown:', bold: true, size: 22 })], spacing: { before: 200, after: 100 } }));
      details.modelBreakdown.forEach((model) => {
        children.push(new Paragraph({ children: [new TextRun({ text: `  • ${model.model}: ${model.verdict.toUpperCase()} (${model.confidence}% confidence)`, size: 20 })], spacing: { after: 60 } }));
      });
    }
  } else {
    if (details.fakeScore !== undefined) children.push(infoRow('Fake Score', `${details.fakeScore}%`));
    if (details.realScore !== undefined) children.push(infoRow('Real Score', `${details.realScore}%`));
    if (details.framesAnalyzed !== undefined) children.push(infoRow('Frames Analyzed', details.framesAnalyzed));
    if (details.fakeFrames !== undefined) children.push(infoRow('Flagged Frames', details.fakeFrames));
    if (details.avgFakeScore !== undefined) children.push(infoRow('Average Frame Score', `${details.avgFakeScore}%`));

    if (details.modelBreakdown && details.modelBreakdown.length > 0) {
      children.push(spacer());
      children.push(new Paragraph({ children: [new TextRun({ text: 'Model Ensemble Breakdown:', bold: true, size: 22 })], spacing: { before: 200, after: 100 } }));
      details.modelBreakdown.forEach((model) => {
        children.push(new Paragraph({ children: [new TextRun({ text: `  • ${model.model}: ${model.verdict.toUpperCase()} (${model.confidence}% confidence)`, size: 20 })], spacing: { after: 60 } }));
      });
    }
  }

  children.push(spacer());
  children.push(spacer());
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: 'Legal Disclaimer', color: '666666', size: 22 })],
      spacing: { before: 300, after: 150 },
    })
  );
  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text:
            'This report is generated by Sentinel AI, an automated detection platform. ' +
            'The results represent probabilistic assessments based on machine learning models ' +
            'and should not be interpreted as legal determinations. Users should consult official ' +
            'UAE authorities for formal cybercrime reporting under Federal Decree-Law No. 34 of 2021.',
          italics: true,
          size: 18,
          color: '666666',
        }),
      ],
    })
  );

  return Packer.toBuffer(
    new Document({
      creator: 'Sentinel AI',
      title: `Forensic Report — ${scan.caseId}`,
      sections: [{ properties: {}, children }],
    })
  );
};

function sectionHeader(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text, bold: true, size: 28, color: '06b6d4' })],
    spacing: { before: 300, after: 200 },
    border: {
      bottom: { color: '06b6d4', space: 4, style: BorderStyle.SINGLE, size: 6 },
    },
  });
}

function infoRow(label, value) {
  return new Paragraph({
    children: [
      new TextRun({ text: `${label}: `, bold: true, size: 22 }),
      new TextRun({ text: String(value), size: 22 }),
    ],
    spacing: { after: 100 },
  });
}

function spacer() {
  return new Paragraph({
    children: [new TextRun({ text: '' })],
    spacing: { after: 150 },
  });
}

function getVerdictColor(verdict) {
  if (['fake', 'malicious', 'phishing'].includes(verdict)) return 'DC2626';
  if (['real', 'safe', 'legitimate'].includes(verdict)) return '10B981';
  return 'F59E0B';
}