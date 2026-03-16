import { redirect } from "next/navigation";

type LegacyCleanerAssignedBookingPageProps = {
  params: Promise<{
    bookingId: string;
  }>;
};

export default async function LegacyCleanerAssignedBookingPage({
  params,
}: LegacyCleanerAssignedBookingPageProps) {
  const { bookingId } = await params;
  redirect(`/cleaner/bookings/assigned/${bookingId}`);
}
