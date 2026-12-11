"use server";

import { normalizeEmployeeEmail, normalizeEmployeePhone } from "@/lib/hr/employee-identity";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type State = {
  ok?: boolean;
  message?: string;
  fullName?: string;
  email?: string;
  phone?: string;
};

export async function submitStaffEnrollment(token: string, _previous: State, form: FormData): Promise<State> {
  const fullName = String(form.get("fullName") ?? "").trim();
  const email = normalizeEmployeeEmail(String(form.get("email") ?? "")) ?? "";
  const phone = String(form.get("phone") ?? "").trim();
  const normalizedPhone = phone && /^[+0-9()[\]\s.-]+$/.test(phone) ? normalizeEmployeePhone(phone) : null;
  const values = { fullName, email, phone };
  if (fullName.length < 2 || fullName.length > 200) return { ...values, message: "Enter your full name." };
  if (!email && !phone) return { ...values, message: "Enter a mobile number or an email address." };
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return { ...values, message: "Enter a valid email address." };
  }
  if (phone && (!normalizedPhone || !/^\+639[0-9]{9}$/.test(normalizedPhone))) {
    return { ...values, message: "Enter a Philippine mobile number like 0917 123 4567." };
  }

  const client = await createServerSupabaseClient();
  const { error } = await client.rpc("hr_submit_staff_enrollment", {
    p_token: token, p_full_name: fullName, p_email: email || null, p_phone: normalizedPhone,
  });
  if (error?.code === "HEN01") return { ...values, message: "This link is no longer active. Ask your employer for a new one." };
  return error ? { ...values, message: "We couldn’t save your details. Try again." } : { ok: true };
}
