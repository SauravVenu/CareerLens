import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyProfileResponseToState,
  coreLoadStudentProfile,
  coreSaveStudentProfile,
  extractSignupFullName,
  ProfileServiceError,
} from "./profileCore.ts";

const SAMPLE_PROFILE = {
  id: "00000000-0000-0000-0000-000000000001",
  full_name: "Aarav Sharma",
  current_education_level: "12th",
  board_or_curriculum: "CBSE",
  self_description: "Interested in robotics and software.",
  created_at: "2026-12-29T10:00:00Z",
  updated_at: "2026-12-29T10:00:00Z",
};

describe("profileCore — Student Profile API integration", () => {
  it("loads existing profile when GET /api/v1/auth/me reports profile_exists=true", async () => {
    let profileCalls = 0;
    const res = await coreLoadStudentProfile({
      getAuthMe: async () => ({
        user_id: SAMPLE_PROFILE.id,
        email: "aarav@example.com",
        profile_exists: true,
      }),
      getProfile: async () => {
        profileCalls += 1;
        return SAMPLE_PROFILE;
      },
    });

    assert.equal(profileCalls, 1);
    assert.equal(res.authMe.profile_exists, true);
    assert.equal(res.profile?.full_name, "Aarav Sharma");
  });

  it("skips GET /api/v1/profile for new students when profile_exists=false", async () => {
    let profileCalls = 0;
    const res = await coreLoadStudentProfile({
      getAuthMe: async () => ({
        user_id: SAMPLE_PROFILE.id,
        email: "new@example.com",
        profile_exists: false,
      }),
      getProfile: async () => {
        profileCalls += 1;
        return SAMPLE_PROFILE;
      },
    });

    assert.equal(profileCalls, 0);
    assert.equal(res.profile, null);
  });

  it("creates a new profile via POST /api/v1/profile with required fields", async () => {
    let capturedPayload = null;
    const result = await coreSaveStudentProfile(
      {
        exists: false,
        previous: { fullName: "", level: "", board: "", about: "" },
        next: {
          fullName: "  Aarav Sharma ",
          level: "12th",
          board: "CBSE",
          about: "Interested in robotics and software.",
        },
      },
      {
        getProfile: async () => SAMPLE_PROFILE,
        createProfile: async (payload) => {
          capturedPayload = payload;
          return SAMPLE_PROFILE;
        },
        patchProfile: async () => {
          throw new Error("Should not patch on create");
        },
      }
    );

    assert.equal(result.created, true);
    assert.equal(result.updated, false);
    assert.deepEqual(capturedPayload, {
      full_name: "Aarav Sharma",
      current_education_level: "12th",
      board_or_curriculum: "CBSE",
      self_description: "Interested in robotics and software.",
    });
  });

  it("rejects profile creation if education level or full name is missing", async () => {
    await assert.rejects(
      () =>
        coreSaveStudentProfile(
          {
            exists: false,
            previous: { fullName: "", level: "", board: "", about: "" },
            next: { fullName: "Aarav", level: "", board: "CBSE", about: "" },
          },
          {
            getProfile: async () => SAMPLE_PROFILE,
            createProfile: async () => SAMPLE_PROFILE,
            patchProfile: async () => SAMPLE_PROFILE,
          }
        ),
      (err) => err instanceof ProfileServiceError && err.code === "VALIDATION_ERROR"
    );
  });

  it("updates only changed fields via PATCH /api/v1/profile and avoids empty PATCH", async () => {
    let patchCalls = 0;
    let capturedPatch = null;

    const noOp = await coreSaveStudentProfile(
      {
        exists: true,
        previous: { fullName: "Aarav Sharma", level: "12th", board: "CBSE", about: "Hi" },
        next: { fullName: "Aarav Sharma", level: "12th", board: "CBSE", about: "Hi" },
      },
      {
        getProfile: async () => SAMPLE_PROFILE,
        createProfile: async () => SAMPLE_PROFILE,
        patchProfile: async () => {
          patchCalls += 1;
          return SAMPLE_PROFILE;
        },
      }
    );
    assert.equal(patchCalls, 0);
    assert.equal(noOp.updated, false);

    const updated = await coreSaveStudentProfile(
      {
        exists: true,
        previous: { fullName: "Aarav Sharma", level: "12th", board: "CBSE", about: "Old" },
        next: { fullName: "Aarav Sharma", level: "12th", board: "IB", about: "Old" },
      },
      {
        getProfile: async () => SAMPLE_PROFILE,
        createProfile: async () => SAMPLE_PROFILE,
        patchProfile: async (patch) => {
          patchCalls += 1;
          capturedPatch = patch;
          return { ...SAMPLE_PROFILE, board_or_curriculum: "IB" };
        },
      }
    );
    assert.equal(patchCalls, 1);
    assert.deepEqual(capturedPatch, { board_or_curriculum: "IB" });
    assert.equal(updated.updated, true);
    assert.equal(updated.profile?.board_or_curriculum, "IB");
  });

  it("recovers cleanly from 409 PROFILE_ALREADY_EXISTS without losing edits", async () => {
    let patched = null;
    const res = await coreSaveStudentProfile(
      {
        exists: false,
        previous: { fullName: "", level: "", board: "", about: "" },
        next: {
          fullName: "Aarav Sharma",
          level: "12th",
          board: "IB",
          about: "Interested in robotics and software.",
        },
      },
      {
        createProfile: async () => {
          throw { status: 409, code: "PROFILE_ALREADY_EXISTS", message: "Already exists" };
        },
        getProfile: async () => SAMPLE_PROFILE,
        patchProfile: async (patch) => {
          patched = patch;
          return { ...SAMPLE_PROFILE, board_or_curriculum: "IB" };
        },
      }
    );

    assert.equal(res.created, false);
    assert.equal(res.updated, true);
    assert.deepEqual(patched, { board_or_curriculum: "IB" });
  });

  it("maps 401 unauthorized and network failures into typed ProfileServiceError", async () => {
    await assert.rejects(
      () =>
        coreLoadStudentProfile({
          getAuthMe: async () => {
            throw { status: 401, code: "UNAUTHORIZED", message: "Expired" };
          },
          getProfile: async () => SAMPLE_PROFILE,
        }),
      (err) => err instanceof ProfileServiceError && err.code === "SESSION_EXPIRED"
    );

    await assert.rejects(
      () =>
        coreLoadStudentProfile({
          getAuthMe: async () => {
            throw { status: 0, message: "Failed to fetch" };
          },
          getProfile: async () => SAMPLE_PROFILE,
        }),
      (err) => err instanceof ProfileServiceError && err.code === "NETWORK_ERROR"
    );
  });

  it("preserves existing academic and attribute state when applying profile response and extracts signup full_name", () => {
    assert.equal(extractSignupFullName({ full_name: "  Riya   Patel  " }), "Riya Patel");
    assert.equal(extractSignupFullName(null), "");

    const existingState = {
      fullName: "",
      level: "",
      board: "",
      about: "",
      acad: {
        c10: { completionStatus: "completed", rows: [{ id: "r1", subjectName: "Math", marksObtained: "95", maxMarks: "100" }] },
        c12: { completionStatus: "", rows: [] },
      },
      attributes: {
        strength: [{ id: "a1", label: "Logic", notes: "" }],
        weakness: [],
        interest: [],
        skill: [],
      },
    };

    const merged = applyProfileResponseToState(existingState, SAMPLE_PROFILE);
    assert.equal(merged.fullName, "Aarav Sharma");
    assert.equal(merged.level, "12th");
    assert.equal(merged.board, "CBSE");
    assert.equal(merged.acad.c10.rows[0].subjectName, "Math");
    assert.equal(merged.attributes.strength[0].label, "Logic");
  });

  it("supports Class 10 profile creation and updating education level from 10th to 12th", async () => {
    let createdLevel = null;
    let patchedLevel = null;

    const class10Profile = { ...SAMPLE_PROFILE, current_education_level: "10th" };
    const created = await coreSaveStudentProfile(
      {
        exists: false,
        previous: { fullName: "", level: "", board: "", about: "" },
        next: { fullName: "Aarav Sharma", level: "10th", board: "CBSE", about: "" },
      },
      {
        getProfile: async () => class10Profile,
        createProfile: async (payload) => {
          createdLevel = payload.current_education_level;
          return class10Profile;
        },
        patchProfile: async () => class10Profile,
      }
    );
    assert.equal(created.created, true);
    assert.equal(createdLevel, "10th");

    const updated = await coreSaveStudentProfile(
      {
        exists: true,
        previous: { fullName: "Aarav Sharma", level: "10th", board: "CBSE", about: "" },
        next: { fullName: "Aarav Sharma", level: "12th", board: "CBSE", about: "" },
      },
      {
        getProfile: async () => class10Profile,
        createProfile: async () => class10Profile,
        patchProfile: async (patch) => {
          patchedLevel = patch.current_education_level;
          return SAMPLE_PROFILE;
        },
      }
    );
    assert.equal(updated.updated, true);
    assert.equal(patchedLevel, "12th");
  });
});
