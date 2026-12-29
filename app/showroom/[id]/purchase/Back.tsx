"use client";

import { useRouter } from "next/navigation";

export default function BackButton() {
  const router = useRouter();
// 
  return (
    <button
      onClick={() => router.back()}
      className="cursor-pointer flex items-center gap-2 px-4 py-2 rounded-full text-sm bg-white/5 backdrop-blur-md border border-white/10 text-neutral-300 hover:bg-white/10 transition-colors"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M19 12H5" />
        <path d="M12 19l-7-7 7-7" />
      </svg>
      Back
    </button>
  );
}