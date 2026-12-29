"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Car as CarIcon,
  DollarSign,
  Mail,
  Phone,
  Settings,
  ShoppingBag,
  Users,
  Wallet,
} from "lucide-react";
import type { SessionUser } from "@/lib/IAM/session";
import type { Car, Payment, Sales, User } from "@/lib/types";
import ConversationsSidebar from "@/app/chat/components/conv";

type Props = {
  user: SessionUser;
  cars: Car[];
  sales: Sales[];
  payments: Payment[];
  customers: User[];
};

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">
      {children}
    </p>
  );
}

function CardShell({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-white/[0.06] bg-neutral-900/70 shadow-[0_1px_0_0_rgba(255,255,255,0.03)_inset] ${className}`}
    >
      {children}
    </div>
  );
}

export default function Profile({ user, cars, sales, payments, customers }: Props) {
  const currentUser = { user_id: user.user_id, full_name: user.full_name };

  const activeCars = cars.filter((c) => c.status === "available").length;
  const totalRevenue = payments
    .filter((p) => p.status === "paid" || p.status === "completed")
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  return (
    <div className="relative min-h-full w-full bg-neutral-950 p-5">
      <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-[1.15fr_1fr_0.95fr]">
        {/* Left & center top row: Account + KPIs */}
        <div className="space-y-4 lg:col-span-2">
          <div className="grid gap-4 md:grid-cols-2">
            <AccountCard user={user} />
            <OverviewStats
              activeCars={activeCars}
              totalCars={cars.length}
              salesCount={sales.length}
              customersCount={customers.length}
              totalRevenue={totalRevenue}
            />
          </div>

          <RecentPaymentsCard payments={payments} />
        </div>

        {/* Right column: real conversations */}
        <CardShell className="flex min-h-[420px] flex-col overflow-hidden bg-black">
          <ConversationsSidebar
            currentUser={currentUser}
            className="border-none"
            referer="dashboard"
          />
        </CardShell>
      </div>
    </div>
  );
}

function AccountCard({ user }: { user: SessionUser }) {
  const router = useRouter();
  const [switching, setSwitching] = useState(false);

  const initials = user.full_name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const createdDate = new Date(user.created_at as unknown as string);
  const memberSince = Number.isNaN(createdDate.getTime())
    ? "—"
    : createdDate.toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      });

  const canSwitchToCustomer = user.role !== "customer";

  async function handleSwitchToCustomer() {
    if (switching) return;
    setSwitching(true);
    try {
      const res = await fetch("/api/switchUser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetRole: "customer" }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        setSwitching(false);
        return;
      }
      router.push("/showroom");
      router.refresh();
    } catch {
      setSwitching(false);
    }
  }

  return (
    <CardShell className="flex flex-col justify-between p-5">
      <div>
        <div className="flex items-center justify-between">
          <Eyebrow>Owner profile</Eyebrow>
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] font-medium capitalize text-neutral-300">
            {user.role}
          </span>
        </div>

        <div className="mt-4 flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/15 bg-neutral-800 text-sm font-semibold text-white">
            {initials}
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-white">
              {user.full_name}
            </h2>
            <p className="text-xs text-stone-400">Member since {memberSince}</p>
          </div>
        </div>

        <div className="mt-4 space-y-2 border-t border-white/[0.06] pt-4 text-xs text-stone-300">
          <div className="flex items-center gap-2.5 truncate">
            <Mail size={14} className="shrink-0 text-stone-500" />
            <span className="truncate">{user.email}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Phone size={14} className="shrink-0 text-stone-500" />
            <span>{user.phone ?? "No phone added"}</span>
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Link
          href="/settings"
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-neutral-200 transition hover:bg-white/10"
        >
          <Settings size={13} />
          Edit profile
        </Link>
        {canSwitchToCustomer && (
          <button
            type="button"
            onClick={handleSwitchToCustomer}
            disabled={switching}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-medium text-neutral-950 transition hover:bg-neutral-200 disabled:opacity-60"
          >
            <ArrowLeftRight size={13} />
            {switching ? "Switching…" : "Customer mode"}
          </button>
        )}
      </div>
    </CardShell>
  );
}

function OverviewStats({
  activeCars,
  totalCars,
  salesCount,
  customersCount,
  totalRevenue,
}: {
  activeCars: number;
  totalCars: number;
  salesCount: number;
  customersCount: number;
  totalRevenue: number;
}) {
  const stats = [
    {
      label: "Available cars",
      value: `${activeCars} / ${totalCars}`,
      icon: CarIcon,
    },
    {
      label: "Total sales",
      value: String(salesCount),
      icon: ShoppingBag,
    },
    {
      label: "Paid revenue",
      value: `€${totalRevenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}`,
      icon: DollarSign,
    },
    {
      label: "Customers",
      value: String(customersCount),
      icon: Users,
    },
  ];

  return (
    <CardShell className="flex flex-col p-5">
      <Eyebrow>Fleet snapshot</Eyebrow>
      <div className="mt-4 grid flex-1 grid-cols-2 gap-3">
        {stats.map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="rounded-xl border border-white/[0.06] bg-black/40 p-3.5"
          >
            <div className="flex items-center justify-between text-stone-500">
              <span className="text-[11px]">{label}</span>
              <Icon size={13} />
            </div>
            <p className="mt-2 text-xl font-semibold text-white">{value}</p>
          </div>
        ))}
      </div>
    </CardShell>
  );
}

function RecentPaymentsCard({ payments }: { payments: Payment[] }) {
  const recent = [...payments]
    .sort(
      (a, b) =>
        new Date(b.payment_date as unknown as string).getTime() -
        new Date(a.payment_date as unknown as string).getTime(),
    )
    .slice(0, 6);

  return (
    <CardShell className="p-5">
      <div className="flex items-center justify-between">
        <Eyebrow>Recent payments</Eyebrow>
        <span className="inline-flex items-center gap-1.5 text-xs text-stone-500">
          <Wallet size={13} />
          {payments.length} total
        </span>
      </div>

      {recent.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-stone-500">
          No payments recorded yet.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-stone-500">
              <tr>
                <th className="pb-2.5 pr-4 font-medium">Reference</th>
                <th className="pb-2.5 pr-4 font-medium">Method</th>
                <th className="pb-2.5 pr-4 font-medium">Date</th>
                <th className="pb-2.5 pr-4 font-medium">Status</th>
                <th className="pb-2.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {recent.map((payment) => {
                const date = new Date(payment.payment_date as unknown as string);
                const formattedDate = Number.isNaN(date.getTime())
                  ? "—"
                  : date.toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    });

                return (
                  <tr key={payment.payment_id} className="text-stone-300">
                    <td className="py-3 pr-4 font-mono text-[11px] text-white">
                      {payment.transaction_ref || `#${payment.payment_id}`}
                    </td>
                    <td className="py-3 pr-4 capitalize">
                      {payment.payment_method || "—"}
                    </td>
                    <td className="py-3 pr-4 text-stone-400">{formattedDate}</td>
                    <td className="py-3 pr-4">
                      <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] capitalize">
                        {payment.status}
                      </span>
                    </td>
                    <td className="py-3 text-right font-medium text-white">
                      €{Number(payment.amount || 0).toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </CardShell>
  );
}
