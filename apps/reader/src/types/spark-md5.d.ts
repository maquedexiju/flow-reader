declare module 'spark-md5' {
  export default class SparkMD5 {
    constructor()
    append(str: string): SparkMD5
    appendBinary(contents: string): SparkMD5
    end(raw?: boolean): string
    static hash(str: string, raw?: boolean): string
    static hashBinary(contents: string, raw?: boolean): string
    static ArrayBuffer: {
      hash(buffer: ArrayBuffer): string
    }
  }
}
