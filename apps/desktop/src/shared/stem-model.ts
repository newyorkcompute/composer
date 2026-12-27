import { z } from "zod";
import { musicRequestIdSchema } from "@composer/ai-music/music-generation-schema";

/**
 * Meta's HTDemucs (MIT), cut into pieces that run one after the other so that each
 * fits on a graphics card. From https://huggingface.co/monteslu/htdemucs-web-onnx.
 */
export const STEM_MODEL_REVISION = "a4a57cc0cf707e5b9a3e6ad3c2c4b21fcbe608c1";

export const STEM_MODEL_FILES = [
  { name: "htdemucs_p00.onnx", bytes: 28_110, sha256: "dc981b294afd05180890334d7a1994bd01af049c828634f5e9589c996baf9342" },
  { name: "htdemucs_p01.onnx", bytes: 16_551_977, sha256: "a3dbe16bfa14cc438bc9906e7949658794d4df8a23260815d4ebc7bbaa0e2cba" },
  { name: "htdemucs_p02.onnx", bytes: 293_808, sha256: "2dd65ec05b6d1b3eba32394b7c39c3081d7086542373a5011e01a414b4f8504e" },
  { name: "htdemucs_p03.onnx", bytes: 6_207_085, sha256: "e306ad650ef8f41c34f5c68b0f25fbc2d9944ebecc810dddfd00e96f9370bf82" },
  { name: "htdemucs_p04.onnx", bytes: 21_052, sha256: "b67b06ddbacdce6d25f3c2390018b1c3cac81124e85e99abeaab223b7a5ea4bd" },
  { name: "htdemucs_p05.onnx", bytes: 36_401, sha256: "72800f59b4897a8d4768ae89a60712c24c3b35528348b6d3298a53cceed1df2a" },
  { name: "htdemucs_p06.onnx", bytes: 293_435, sha256: "3a13a16ba15a5a6b1afb99597ab4dc72333d002d634964017244b46fec14be7d" },
  { name: "htdemucs_p07.onnx", bytes: 6_205_601, sha256: "745602c473ea3887e483fd2ced4ed191356294c9591d0cf595c9cf048c81ebf1" },
  { name: "htdemucs_p08.onnx", bytes: 16_789_948, sha256: "9885a20cd42090b0033c2dc9be4f236b15e930896d0040caf684f0600402e0a0" },
  { name: "htdemucs_p09.onnx", bytes: 12_663_168, sha256: "c477f4ce84e2a936effab2a2c6260dba42a4062e02fddeb5f18afe1d2c757615" },
  { name: "htdemucs_p10.onnx", bytes: 12_656_234, sha256: "56cc39a9bb812a5cd4daefe0a0d903dc7b752866d88694b4e7063dcf764a6060" },
  { name: "htdemucs_p11.onnx", bytes: 12_663_251, sha256: "6bbb50b8afe31ea1dce6c9c2a5025d5dd35a05331841eeeade983ac443b21e09" },
  { name: "htdemucs_p12.onnx", bytes: 12_655_956, sha256: "857583f4618a255f675cb146aef3276cf3aca682a0df34c05c2913ef6197ed50" },
  { name: "htdemucs_p13.onnx", bytes: 22_007_636, sha256: "a72774f04ee131596066c9768f430f8671e85635a44b56972310e368a3a5f71b" },
  { name: "htdemucs_p14.onnx", bytes: 5_149_584, sha256: "90542229d4662c01e428282838d1b39b840dfce7f2081a4ac5157e7b6fd3b6e3" },
  { name: "htdemucs_p15.onnx", bytes: 884_773, sha256: "e46d3a24d84627ed85b13328a07e2717a9ddfdfb7fe8e318739d08db022b97c3" },
  { name: "htdemucs_p16.onnx", bytes: 441_716, sha256: "1f4acdec85a277613cc7929d4f51601ce0a58bee5f77034f437192b7a8db0d66" },
  { name: "htdemucs_p17.onnx", bytes: 184_145, sha256: "396a306a69ab388eb4b6773106c10862bb3249808109144c2d8e9b49c1d28988" },
  { name: "htdemucs_p18.onnx", bytes: 43_437, sha256: "488d9cb2672cb1211a719a9170c76eef1cf1d278d832f8a756ce4cfa85836346" },
  { name: "htdemucs_p19.onnx", bytes: 73_203, sha256: "331d197571f917b752416592b3cc776ede027a87258adf461d65bfd5753db327" },
  { name: "htdemucs_p20.onnx", bytes: 30_725, sha256: "b7acdfcda80ca8d1f23768af12ec8b93d5b46d5f3918629859380ee5d864777e" },
] as const;

export const stemModelFileRequestSchema = z
  .object({
    requestId: musicRequestIdSchema,
    index: z.number().int().min(0).max(STEM_MODEL_FILES.length - 1),
  })
  .strict();

export type StemModelFileRequest = z.infer<typeof stemModelFileRequestSchema>;
