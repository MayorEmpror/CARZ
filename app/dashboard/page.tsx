import DashboardLayout from "./DashboardLayout";
import { getCarByUserId } from "@/lib/api/car";
import { getSalesByUserId } from "@/lib/api/sales";
import { getCustomers } from "@/lib/api/customers";
import { getPaymentsByUserId } from "@/lib/api/payments";
import { requireUser } from "@/lib/IAM/validators";
import { getCarwithPerfByUserId } from "@/lib/api/carperf";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";

export default async function dashbaord() {
  const user = await requireUser();
  if (user.role != "owner") {
    redirect("/login");
  }

  // The helpers call the API routes. This page is a server component, so its
  // fetch would otherwise arrive without the session cookie — and after 0.3
  // those routes reject anonymous requests. Forward the cookie and the request
  // origin so the server-side calls authenticate like the browser's.
  const cookieHeader = (await cookies()).toString();
  const host = (await headers()).get("host");
  const apiOptions = {
    baseUrl: host ? `http://${host}` : process.env.HOST,
    cookie: cookieHeader,
  };

  const cars = await getCarByUserId(user.user_id, apiOptions);
  const sales = await getSalesByUserId(user.user_id, apiOptions);
  const carswithperf = await getCarwithPerfByUserId(user.user_id, apiOptions);
  const customers = await getCustomers(apiOptions);
  const payments = await getPaymentsByUserId(user.user_id, apiOptions);
  // over here we will need to check if the owner account is there, if not go to register as owner
  return (
    <DashboardLayout
      initialCars={cars}
      sales={sales}
      payments={payments}
      customers={customers}
      user={user}
      carswithperf={carswithperf}
    />
  );
}
