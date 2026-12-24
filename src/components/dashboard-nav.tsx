"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  BriefcaseBusiness,
  Users,
  MessagesSquare,
  UserRound,
  Bell,
  Bookmark,
  ShieldCheck,
  Truck,
  Boxes,
  Send,
  Star,
  FileStack,
  Handshake,
  CalendarClock,
} from "lucide-react";
import type { AccountRole } from "@/lib/domain";

export function DashboardNav({ role }: { role: AccountRole }) {
  const path = usePathname();
  const items = [
    { href: "/dashboard", label: "Action centre", icon: LayoutDashboard },
    {
      href: role === "COMPANY" ? "/dashboard/requirements" : "/requirements",
      label: role === "COMPANY" ? "My requirements" : "Find work",
      icon: BriefcaseBusiness,
    },
    ...(role === "COMPANY"
      ? [
          {
            href: "/dashboard/templates",
            label: "Templates",
            icon: FileStack,
          },
          {
            href: "/dashboard/network",
            label: "Preferred network",
            icon: Star,
          },
        ]
      : []),
    {
      href: "/dashboard/applications",
      label:
        role === "COMPANY"
          ? "Applicants & proposals"
          : role === "VENDOR"
            ? "My proposals"
            : "My applications",
      icon: Users,
    },
    ...(role !== "ADMIN"
      ? [
          {
            href: "/dashboard/offers",
            label: "Commercial offers",
            icon: Handshake,
          },
        ]
      : []),
    ...(role === "VENDOR"
      ? [
          {
            href: "/dashboard/manpower",
            label: "Manpower listings",
            icon: Boxes,
          },
        ]
      : role === "COMPANY"
        ? [{ href: "/manpower", label: "Browse manpower", icon: Boxes }]
        : []),
    ...(["COMPANY", "VENDOR", "WORKER"].includes(role)
      ? [
          {
            href: "/dashboard/invitations",
            label:
              role === "COMPANY" ? "Invitations sent" : "Invitations received",
            icon: Send,
          },
          {
            href: "/dashboard/availability",
            label: role === "COMPANY" ? "Project schedule" : "Availability",
            icon: CalendarClock,
          },
        ]
      : []),
    { href: "/dashboard/deployments", label: "Deployments", icon: Truck },
    { href: "/dashboard/messages", label: "Messages", icon: MessagesSquare },
    { href: "/dashboard/notifications", label: "Notifications", icon: Bell },
    {
      href: "/dashboard/saved",
      label: role === "COMPANY" ? "Saved & recent" : "Saved & history",
      icon: Bookmark,
    },
    { href: "/dashboard/profile", label: "My profile", icon: UserRound },
    ...(role === "ADMIN"
      ? [
          {
            href: "/dashboard/admin",
            label: "Administration",
            icon: ShieldCheck,
          },
        ]
      : []),
  ];
  return (
    <aside className="sidebar" aria-label="Workspace navigation">
      <small>{role} WORKSPACE</small>
      {items.map((i) => {
        const active =
          i.href === "/dashboard"
            ? path === "/dashboard"
            : path === i.href || path.startsWith(`${i.href}/`);
        return (
          <Link className={active ? "active" : ""} href={i.href} key={i.href}>
            <i.icon size={17} />
            {i.label}
          </Link>
        );
      })}
    </aside>
  );
}
