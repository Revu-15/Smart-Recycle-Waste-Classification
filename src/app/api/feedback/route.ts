import { NextResponse } from "next/server";
import { addFeedbackRecord, getFeedbackRecords, updateFeedbackReview } from "@/lib/server-store";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || "all";
    const hardOnly = searchParams.get("isHardExample") === "true";

    const records = await getFeedbackRecords({
      status: status === "all" ? undefined : status,
      isHardExample: hardOnly ? true : undefined,
    });

    return NextResponse.json(records, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to fetch feedback records." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const normalizedBody = {
      ...body,
      correctLabel: body.correctLabel ?? body.correctedLabel ?? body.userSelectedClass ?? body.predictedLabel,
      userFeedback: body.userFeedback ?? body.feedbackType ?? "incorrect",
    };

    const record = await addFeedbackRecord(normalizedBody);
    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to save feedback." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const { id, action, verifiedClass, reviewer } = body;

    if (!id || !action || !["approve", "reject", "change_class"].includes(action)) {
      return NextResponse.json(
        { error: "Missing required fields: id and valid action ('approve', 'reject', 'change_class')." },
        { status: 400 }
      );
    }

    const updated = await updateFeedbackReview(id, action, verifiedClass, reviewer || "admin");
    return NextResponse.json(updated, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update feedback review." },
      { status: 500 }
    );
  }
}
