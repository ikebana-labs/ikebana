// macOS helper for the disposable local demo. No recording or network.
// The receiver supplies a private pipe. Never print images or decoded text.
import AVFoundation
import CoreImage
import Foundation

final class Reader: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    let sink: FileHandle?
    let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: nil,
                              options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])!
    var previous = ""
    var last = 0.0
    init(_ sink: FileHandle?) { self.sink = sink }
    func read(_ image: CIImage) -> String? {
        for case let qr as CIQRCodeFeature in detector.features(in: image) {
            guard let s = qr.messageString, s.utf8.count == 71,
                  s.hasPrefix("IKT1:"), s.dropFirst(5).utf8.allSatisfy({
                      (65...90).contains($0) || (50...55).contains($0)
                  }) else { continue }
            return s
        }
        return nil
    }
    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                       from connection: AVCaptureConnection) {
        let now = ProcessInfo.processInfo.systemUptime
        guard now-last >= 0.16, let pixel = CMSampleBufferGetImageBuffer(sampleBuffer) else {return}
        last = now
        autoreleasepool {
            guard let code = read(CIImage(cvPixelBuffer: pixel)), code != previous else {return}
            previous = code
            sink?.write(Data((code+"\n").utf8))
        }
    }
}

let args = CommandLine.arguments
if args.count == 2 && args[1] == "--self-test" {
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard input.count == 240*240 else { exit(4) }
    let image = CIImage(bitmapData: input, bytesPerRow: 240, size: CGSize(width:240,height:240),
                        format: .L8, colorSpace: CGColorSpaceCreateDeviceGray())
    guard let decoded = Reader(nil).read(image),
          decoded == "IKT1:" + String(repeating:"A", count:66) else {exit(5)}
    exit(0)
}
guard args.count == 2, let fd = Int32(args[1]), fd > 2 else { exit(2) }
var info = stat()
guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFIFO else {exit(2)}
let pipe = FileHandle(fileDescriptor:fd,closeOnDealloc:true)
let reader = Reader(pipe)
let session = AVCaptureSession()
func begin(_ granted: Bool) {
    guard granted else {exit(3)}
    guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for:.video, position:.unspecified),
          let input = try? AVCaptureDeviceInput(device: camera),
          session.canAddInput(input) else {exit(4)}
    session.addInput(input)
    if session.canSetSessionPreset(.high) {session.sessionPreset = .high}
    let output = AVCaptureVideoDataOutput()
    output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA]
    output.alwaysDiscardsLateVideoFrames = true
    output.setSampleBufferDelegate(reader,queue:DispatchQueue(label:"local.ikebana.qr"))
    guard session.canAddOutput(output) else {exit(4)}
    session.addOutput(output)
    session.startRunning()
    guard session.isRunning else {exit(4)}
    pipe.write(Data("READY\n".utf8))
}
AVCaptureDevice.requestAccess(for:.video) { granted in
    DispatchQueue.main.async {begin(granted)}
}
Timer.scheduledTimer(withTimeInterval:1, repeats:true) { _ in
    if getppid()==1 {exit(0)}
}
DispatchQueue.main.asyncAfter(deadline:.now()+180) {exit(6)}
RunLoop.main.run()
