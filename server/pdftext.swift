import Foundation
import PDFKit
let path = CommandLine.arguments[1]
guard let doc = PDFDocument(url: URL(fileURLWithPath: path)) else { exit(1) }
for i in 0..<doc.pageCount {
  if let s = doc.page(at: i)?.string, !s.isEmpty { print(s) }
}
