import { useState } from "react";
import type { Draft } from "./api";
import { api } from "./api";

const RISK_COLORS = {
  low: "bg-green-100 text-green-800",
  medium: "bg-yellow-100 text-yellow-800",
  high: "bg-red-100 text-red-800",
};

export function DraftCard({ draft, onChange }: { draft: Draft; onChange: () => void }) {
  const [text, setText] = useState(draft.text);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const dirty = text !== draft.text;

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      onChange();
    } catch (e) {
      alert(String(e));
    } finally {
      setBusy(false);
    }
  }

  const chars = text.length;
  const overLimit = chars > 280;

  return (
    <div className="border rounded-lg p-4 bg-white shadow-sm space-y-3">
      <div className="flex items-center gap-2 text-xs">
        <span className={`px-2 py-0.5 rounded-full font-medium ${RISK_COLORS[draft.risk]}`}>
          {draft.risk} risk
        </span>
        <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">
          {draft.post_candidates?.type ?? "unknown"}
        </span>
        <span className="text-gray-400">variant {draft.variant}</span>
        <span className={`ml-auto ${overLimit ? "text-red-600 font-bold" : "text-gray-500"}`}>
          {chars}/280
        </span>
      </div>

      {editing ? (
        <textarea
          className="w-full border rounded p-2 text-sm min-h-[100px]"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      ) : (
        <p className="text-sm whitespace-pre-wrap">{text}</p>
      )}

      {draft.post_candidates?.facts && draft.post_candidates.facts.length > 0 && (
        <details className="text-xs text-gray-500">
          <summary className="cursor-pointer">source facts</summary>
          <ul className="list-disc ml-4 mt-1">
            {draft.post_candidates.facts.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </details>
      )}

      <div className="flex gap-2 flex-wrap">
        {editing ? (
          <>
            <button
              disabled={busy || (!dirty && true) || overLimit}
              onClick={() =>
                act(async () => {
                  if (dirty) await api.updateDraft(draft.id, { text });
                  setEditing(false);
                })
              }
              className="px-3 py-1.5 text-sm rounded bg-blue-600 text-white disabled:opacity-40"
            >
              save
            </button>
            <button
              onClick={() => {
                setText(draft.text);
                setEditing(false);
              }}
              className="px-3 py-1.5 text-sm rounded bg-gray-200"
            >
              cancel
            </button>
          </>
        ) : (
          <>
            <button
              disabled={busy || overLimit}
              onClick={() =>
                act(async () => {
                  const { intent_url } = await api.openInX(draft.id);
                  await api.updateDraft(draft.id, { status: "ready" });
                  window.open(intent_url, "_blank");
                })
              }
              className="px-3 py-1.5 text-sm rounded bg-black text-white disabled:opacity-40"
            >
              open in X
            </button>
            <button
              disabled={busy}
              onClick={() => setEditing(true)}
              className="px-3 py-1.5 text-sm rounded bg-gray-200"
            >
              edit
            </button>
            <button
              disabled={busy}
              onClick={() => act(() => api.updateDraft(draft.id, { status: "rejected" }))}
              className="px-3 py-1.5 text-sm rounded bg-red-100 text-red-700"
            >
              reject
            </button>
          </>
        )}
      </div>
    </div>
  );
}
