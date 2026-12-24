"use client";

import { Download, Printer } from "lucide-react";

export function PrintSummaryControls({
  filename,
  summaryText,
}: {
  filename: string;
  summaryText: string;
}) {
  const downloadText = () => {
    const blob = new Blob([summaryText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="actions no-print">
      <button
        type="button"
        className="button small"
        onClick={() => window.print()}
      >
        <Printer size={15} /> Print / Save as PDF
      </button>
      <button
        type="button"
        className="button secondary small"
        onClick={downloadText}
      >
        <Download size={15} /> Download text summary
      </button>
    </div>
  );
}
