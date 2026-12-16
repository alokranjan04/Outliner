// The prebuilt browser bundle of mammoth, which needs no Node.js shims.
declare module "mammoth/mammoth.browser.js" {
  interface MammothResult {
    readonly value: string;
    readonly messages: readonly unknown[];
  }
  interface MammothInput {
    readonly arrayBuffer: ArrayBuffer;
  }
  const mammoth: {
    convertToHtml(input: MammothInput): Promise<MammothResult>;
    extractRawText(input: MammothInput): Promise<MammothResult>;
  };
  export default mammoth;
}
