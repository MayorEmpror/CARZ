"use client";
import Sidebar from "@/components/DashboardSideBar";
import { NavItem, Sales, Car, User, Payment, CarDetails } from "@/lib/types";
import type { SessionUser } from "@/lib/IAM/session";
import { useState } from "react";
import { useRouter } from "next/navigation";
import CustomerTab from "@/components/CustomersHandler"
import SalesTab from "./sales/SalesTab"
import  PaymentsTab from "./Tabs/PaymentsTsb"
import Profile from "./Tabs/Profiles"
import CarTab from "../admin/CarHandlers/CarHandler";
import AddCar from "../admin/AddCar";
import ManageCars from "./managecars/ManageCars"

import {
    Menu,
    Car as CarIcon,
    Globe,
    User as UserIcon,
    HelpCircle,
    Check,
    ClipboardPen,
    PlusCircle,
    UserCog,
    Users,
    Wrench
  } from "lucide-react";
  

type Tab = "cars" | "customers" | "sales" | "payments" | "profile" | "addcar" | "manage_cars";

export default function DashboardLayout ({
  initialCars,
  sales,
  customers,
  payments,
  user,
  carswithperf,
}: {
  initialCars: Car[]  ;
  sales: Sales[]  ;
  customers: User[] ;
    payments: Payment[];
  user : SessionUser;
    carswithperf: CarDetails[];

}) {
  const [activeTab, setActiveTab] = useState<Tab>("cars");
  const router = useRouter()
  async function handleLogout ()  {
    const response = await fetch(
        "/api/auth/logout",
        {
            method:"POST"
        }
    );


    const result = await response.json();


    if(result.success){
      router.push("/login");
      router.refresh();
    }
    return 
  };
  const navItems: NavItem<Tab>[] = [
    { tab: "profile", label: "Profile", icon: UserIcon },
    { tab: "cars", label: "Cars", icon: CarIcon },
    { tab: "customers", label: "Customers", icon: Users },
    { tab: "sales", label: "Sales", icon: UserCog },
    { tab: "payments", label: "Payments", icon: ClipboardPen },
    { tab: "addcar", label: "Catalog", icon: PlusCircle },
    { tab : "manage_cars", label : "Analytics", icon: Wrench},
  ];
   return (
    <div className="flex flex-col h-screen bg-black text-white">
      {/* HEADERS */}
      {/* <TopNavbar /> */}
      {/* <StepHeaderBar /> */}

      <div className="flex flex-1 overflow-hidden">
        {/* SIDEBAR */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          navItems={navItems}
          brandName={user.full_name}
          brandSubtitle="Fleet Manager"
          user={{ name: user.full_name, email: user.email }}
          onSettingsClick={() => router.push("/settings")}
          onLogoutClick={handleLogout}
        />

        {/* CONTENT AREA */}
        <div className="flex-1 overflow-y-auto">
          {activeTab === "cars" && <CarTab initialCars={initialCars} />}
          {activeTab === "customers" && (
            <CustomerTab initialCustomers={customers} />
          )}
          {activeTab === "sales" && <SalesTab sales={sales} />}
          {activeTab === "payments" && <PaymentsTab cars={initialCars} />}
          {activeTab === "profile" && (
            <Profile
              user={user}
              cars={initialCars}
              sales={sales}
              payments={payments}
              customers={customers}
            />
          )}
          {activeTab === "addcar" &&  <AddCar user_id = {user.user_id}/>}
          {activeTab === "manage_cars" &&  <ManageCars user_id = {user.user_id} carswithperf={carswithperf}/>}
        </div>
      </div>
    </div>
  );
}
