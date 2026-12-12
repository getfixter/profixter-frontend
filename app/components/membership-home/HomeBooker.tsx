"use client";

import HandymanBooker from "@/app/components/booking4/HandymanBooker";

/*
 * The homepage's booking calendar: the first step of Book a Handyman (the
 * live calendar and the job description), drawn into the hero. "Continue
 * booking" holds the time and opens /book/handyman, where the same saved
 * draft continues with the address, the account, the service and payment.
 */
export default function HomeBooker() {
  return <HandymanBooker embedded />;
}
