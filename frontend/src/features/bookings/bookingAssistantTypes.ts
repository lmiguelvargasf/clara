"use client";

import type { CleaningEstimateResponse } from "@/lib/restClient";

export type BookingRecommendationLabel = "best_fit" | "budget" | "fastest";

export type BookingAssistantSavedAddressOption = {
  assignment_id: number;
  label: string;
  summary: string;
  is_default: boolean;
  address_instructions: string | null;
};

export type BookingAssistantDraft = {
  selected_cleaner_id?: number | null;
  service_date?: string | null;
  start_hour?: number | null;
  end_hour?: number | null;
  photo_analysis_pending?: boolean;
  estimated_time_minutes?: number | null;
  identified_obstacles?: string[];
  special_equipment_needed?: string[];
  preferred_cleaner_name?: string | null;
  budget_cap_cents?: number | null;
  time_cap_hours?: number | null;
  estimated_time_confirmed?: boolean;
  has_service_address?: boolean;
  saved_address_options?: BookingAssistantSavedAddressOption[];
  selected_saved_address_id?: number | null;
  service_address_confirmed?: boolean;
  notes?: string | null;
  context_summary?: string | null;
  selected_recommendation_label?: BookingRecommendationLabel | null;
};

export type BookingAssistantRecommendation = {
  label: BookingRecommendationLabel;
  cleaner_id: number;
  cleaner_first_name: string;
  cleaner_last_name: string;
  average_rating: number | null;
  bio: string | null;
  service_date: string;
  start_hour: number;
  end_hour: number;
  duration_hours: number;
  total_amount_cents: number;
  hourly_rate_cents: number;
  currency: string;
  rationale: string;
};

export type BookingAssistantChatMessage = {
  id: string;
  sender: "assistant" | "user";
  text: string;
};

export type BookingAssistantClientMessage =
  | { type: "session.start"; draft?: BookingAssistantDraft }
  | { type: "session.keepalive" }
  | { type: "user.text"; text: string }
  | { type: "user.audio.chunk"; data: string; mime_type: string }
  | { type: "user.audio.end" }
  | { type: "draft.patch"; draft: BookingAssistantDraft }
  | { type: "session.close" };

export type BookingAssistantServerMessage =
  | {
      type: "status";
      status: string;
      detail?: string;
    }
  | {
      type: "assistant.text";
      text: string;
    }
  | {
      type: "assistant.audio.chunk";
      data: string;
      mime_type?: string;
    }
  | {
      type: "assistant.interrupted";
    }
  | {
      type: "draft.patch";
      draft: BookingAssistantDraft;
    }
  | {
      type: "recommendations.updated";
      recommendations: BookingAssistantRecommendation[];
    }
  | {
      type: "checkout.requested";
      draft?: BookingAssistantDraft;
    }
  | {
      type: "assistant.error";
      detail: string;
    };

export type BookingAssistantPhotoState = {
  estimate: CleaningEstimateResponse | null;
  estimateReceipt: string | null;
  errorMessage: string | null;
  isAnalyzing: boolean;
};
