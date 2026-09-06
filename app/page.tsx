import Link from "next/link";

export default function Home() {
  return (
    <main className="min-h-screen bg-[#080b12] text-white flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-4xl font-bold">
          PHOENIX PROTOCOL
        </h1>

        <p className="text-gray-400 mt-3">
          AI Incident Command Center
        </p>

        <div className="flex gap-4 justify-center mt-8">
          <Link
            href="/dashboard"
            className="px-6 py-3 rounded-xl bg-white text-black font-semibold"
          >
            Open Dashboard
          </Link>

          <Link
            href="/conversation"
            className="px-6 py-3 rounded-xl border border-gray-700"
          >
            Start AI Conversation
          </Link>
        </div>
      </div>
    </main>
  );
}