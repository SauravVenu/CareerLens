import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AcademicsServiceError,
  coreLoadAcademicRecords,
  coreSyncAcademicRecords,
  createEmptyAcademicSections,
} from "./academicsCore.ts";

const REC_10 = {
  id: "aaaa1111-1111-1111-1111-111111111111",
  student_id: "00000000-0000-0000-0000-000000000001",
  education_level: "10th",
  completion_status: "completed",
  stream: null,
  board_or_curriculum: "CBSE",
  academic_year: 2024,
  overall_percentage: "87.50",
  subjects: [
    {
      id: "sub-1",
      academic_record_id: "aaaa1111-1111-1111-1111-111111111111",
      subject_name: "Mathematics",
      marks_obtained: "90.00",
      max_marks: "100.00",
      created_at: "2026-12-29T10:00:00Z",
      updated_at: "2026-12-29T10:00:00Z",
    },
    {
      id: "sub-2",
      academic_record_id: "aaaa1111-1111-1111-1111-111111111111",
      subject_name: "Science",
      marks_obtained: "85.00",
      max_marks: "100.00",
      created_at: "2026-12-29T10:00:00Z",
      updated_at: "2026-12-29T10:00:00Z",
    },
  ],
  created_at: "2026-12-29T10:00:00Z",
  updated_at: "2026-12-29T10:00:00Z",
};

const REC_12 = {
  ...REC_10,
  id: "bbbb2222-2222-2222-2222-222222222222",
  education_level: "12th",
  completion_status: "pursuing",
  stream: "Science",
  academic_year: 2026,
  overall_percentage: null,
  subjects: [],
};

describe("academicsCore — Academic Records & Subject Marks API integration", () => {
  it("loads Class 10 and Class 12 records independently with server IDs and backend percentage", async () => {
    const sections = await coreLoadAcademicRecords({
      listRecords: async () => ({ items: [REC_10, REC_12], total: 2 }),
    });

    assert.equal(sections.c10.recordId, REC_10.id);
    assert.equal(sections.c10.completionStatus, "completed");
    assert.equal(sections.c10.serverOverallPercentage, "87.50");
    assert.equal(sections.c10.rows.length, 2);
    assert.equal(sections.c10.rows[0].serverId, "sub-1");

    assert.equal(sections.c12.recordId, REC_12.id);
    assert.equal(sections.c12.completionStatus, "pursuing");
    assert.equal(sections.c12.serverOverallPercentage, null);
    assert.equal(sections.c12.rows.length, 0);
  });

  it("creates a new academic record without sending overall_percentage and adds subjects", async () => {
    let createdRecordPayload = null;
    const createdSubjects = [];

    const result = await coreSyncAcademicRecords(
      {
        visibleKeys: ["c10"],
        previous: createEmptyAcademicSections(),
        next: {
          c10: {
            completionStatus: "completed",
            rows: [
              { id: "local-1", subjectName: "Mathematics", marksObtained: "90", maxMarks: "100" },
              { id: "local-partial", subjectName: "English", marksObtained: "80", maxMarks: "" },
            ],
          },
          c12: { rows: [] },
        },
      },
      {
        listRecords: async () => ({ items: [], total: 0 }),
        createRecord: async (payload) => {
          createdRecordPayload = payload;
          assert.equal("overall_percentage" in payload, false);
          return { ...REC_10, subjects: [], overall_percentage: null };
        },
        patchRecord: async () => REC_10,
        createSubject: async (_recId, payload) => {
          createdSubjects.push(payload);
          return REC_10.subjects[0];
        },
        patchSubject: async () => REC_10.subjects[0],
        deleteSubject: async () => {},
        getRecord: async () => ({ ...REC_10, subjects: [REC_10.subjects[0]], overall_percentage: "90.00" }),
      }
    );

    assert.deepEqual(createdRecordPayload, {
      education_level: "10th",
      completion_status: "completed",
    });
    assert.equal(createdSubjects.length, 1);
    assert.equal(result.sections.c10.recordId, REC_10.id);
    assert.equal(result.sections.c10.serverOverallPercentage, "90.00");
    // Persisted subject + preserved incomplete draft row
    assert.equal(result.sections.c10.rows.length, 2);
    assert.equal(result.sections.c10.rows[0].serverId, "sub-1");
    assert.equal(result.sections.c10.rows[1].subjectName, "English");
    assert.equal(result.sections.c10.rows[1].serverId, undefined);
  });

  it("executes DELETE before PATCH and POST for subjects and refreshes backend percentage", async () => {
    const calls = [];
    const prev = {
      c10: {
        recordId: REC_10.id,
        completionStatus: "completed",
        serverOverallPercentage: "87.50",
        rows: [
          { id: "sub-1", serverId: "sub-1", subjectName: "Mathematics", marksObtained: "90.00", maxMarks: "100.00" },
          { id: "sub-2", serverId: "sub-2", subjectName: "Science", marksObtained: "85.00", maxMarks: "100.00" },
        ],
      },
      c12: { rows: [] },
    };
    const next = {
      c10: {
        recordId: REC_10.id,
        completionStatus: "completed",
        serverOverallPercentage: "87.50",
        rows: [
          { id: "sub-2", serverId: "sub-2", subjectName: "Science", marksObtained: "95", maxMarks: "100" },
          { id: "local-new", subjectName: "mathematics", marksObtained: "92", maxMarks: "100" },
        ],
      },
      c12: { rows: [] },
    };

    const res = await coreSyncAcademicRecords(
      { visibleKeys: ["c10"], previous: prev, next },
      {
        listRecords: async () => ({ items: [REC_10], total: 1 }),
        createRecord: async () => REC_10,
        patchRecord: async () => REC_10,
        deleteSubject: async (_r, sId) => {
          calls.push(`DELETE:${sId}`);
        },
        patchSubject: async (_r, sId, patch) => {
          calls.push(`PATCH:${sId}`);
          assert.deepEqual(patch, { marks_obtained: "95" });
          return { ...REC_10.subjects[1], marks_obtained: "95.00" };
        },
        createSubject: async (_r, payload) => {
          calls.push(`POST:${payload.subject_name}`);
          return { ...REC_10.subjects[0], id: "sub-3", subject_name: payload.subject_name };
        },
        getRecord: async () => ({ ...REC_10, overall_percentage: "93.50" }),
      }
    );

    assert.deepEqual(calls, ["DELETE:sub-1", "PATCH:sub-2", "POST:mathematics"]);
    assert.equal(res.sections.c10.serverOverallPercentage, "93.50");
  });

  it("blocks case-insensitive duplicate subject names before calling the API", async () => {
    let called = false;
    await assert.rejects(
      () =>
        coreSyncAcademicRecords(
          {
            visibleKeys: ["c10"],
            previous: createEmptyAcademicSections(),
            next: {
              c10: {
                completionStatus: "completed",
                rows: [
                  { id: "1", subjectName: "Physics", marksObtained: "80", maxMarks: "100" },
                  { id: "2", subjectName: "  physics ", marksObtained: "85", maxMarks: "100" },
                ],
              },
              c12: { rows: [] },
            },
          },
          {
            listRecords: async () => ({ items: [], total: 0 }),
            createRecord: async () => {
              called = true;
              return REC_10;
            },
            patchRecord: async () => REC_10,
            createSubject: async () => REC_10.subjects[0],
            patchSubject: async () => REC_10.subjects[0],
            deleteSubject: async () => {},
            getRecord: async () => REC_10,
          }
        ),
      (err) => err instanceof AcademicsServiceError && err.code === "DUPLICATE_SUBJECT"
    );
    assert.equal(called, false);
  });

  it("preserves already-created server recordId on partial failure for retry safety", async () => {
    await assert.rejects(
      () =>
        coreSyncAcademicRecords(
          {
            visibleKeys: ["c10"],
            previous: createEmptyAcademicSections(),
            next: {
              c10: {
                completionStatus: "completed",
                rows: [
                  { id: "local-1", subjectName: "Math", marksObtained: "90", maxMarks: "100" },
                ],
              },
              c12: { rows: [] },
            },
          },
          {
            listRecords: async () => ({ items: [], total: 0 }),
            createRecord: async () => ({ ...REC_10, subjects: [], overall_percentage: null }),
            patchRecord: async () => REC_10,
            createSubject: async () => {
              throw { status: 0, message: "Failed to fetch" };
            },
            patchSubject: async () => REC_10.subjects[0],
            deleteSubject: async () => {},
            getRecord: async () => REC_10,
          }
        ),
      (err) =>
        err instanceof AcademicsServiceError &&
        err.code === "NETWORK_ERROR" &&
        err.partialSections?.c10.recordId === REC_10.id
    );
  });
});
