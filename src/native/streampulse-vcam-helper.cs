// ==========================================================================
// STREAMPULSE STUDIO - NATIVE DIRECT VIRTUAL-CAM WRITER (ZERO OBS NEEDED!)
// Writes 1280x720 30 FPS NV12 frames directly into Windows shared memory
// ("OBSVirtualCamVideo") using the exact obs-studio shared-memory-queue layout.
// Reads length-prefixed JPEG frames from stdin -> Discord, Ome.tv, Zoom & Teams
// receive crystal-clear filtered webcam video WITHOUT OBS Studio running!
// ==========================================================================
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;

[assembly: AssemblyTitle("StreamPulse Virtual-Cam Bridge")]
[assembly: AssemblyDescription("StreamPulse Studio 478-Point 3D Virtual Camera Frame Writer")]
[assembly: AssemblyCompany("StreamPulse")]
[assembly: AssemblyProduct("StreamPulse Studio")]
[assembly: AssemblyCopyright("Copyright (c) StreamPulse")]
[assembly: AssemblyVersion("6.4.4.0")]
[assembly: AssemblyFileVersion("6.4.4.0")]

namespace StreamPulseVCam
{
    [StructLayout(LayoutKind.Sequential, Pack = 8)]
    internal unsafe struct QueueHeader
    {
        public uint write_idx;
        public uint read_idx;
        public uint state;
        public fixed uint offsets[3];
        public uint type;
        public uint cx;
        public uint cy;
        public ulong interval;
        public fixed uint reserved[8];
    }

    internal static unsafe class Program
    {
        private const string VIDEO_NAME = "OBSVirtualCamVideo";
        private const uint PAGE_READWRITE = 0x04;
        private const uint FILE_MAP_ALL_ACCESS = 0xF001F;
        private const uint FILE_MAP_READ = 0x0004;
        private const uint STATE_STARTING = 1;
        private const uint STATE_READY = 2;
        private const uint STATE_STOPPING = 3;
        private const uint FRAME_HEADER_SIZE = 32;

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateFileMappingW(
            IntPtr hFile, IntPtr lpAttributes, uint flProtect,
            uint dwMaximumSizeHigh, uint dwMaximumSizeLow, string lpName);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern IntPtr OpenFileMappingW(uint dwDesiredAccess, bool bInheritHandle, string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr MapViewOfFile(
            IntPtr hFileMappingObject, uint dwDesiredAccess,
            uint dwFileOffsetHigh, uint dwFileOffsetLow, UIntPtr dwNumberOfBytesToMap);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool UnmapViewOfFile(IntPtr lpBaseAddress);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("winmm.dll")]
        private static extern uint timeBeginPeriod(uint uPeriod);

        [DllImport("winmm.dll")]
        private static extern uint timeEndPeriod(uint uPeriod);

        private static uint Align32(uint size) { return (size + 31u) & ~31u; }

        private static volatile bool _running = true;
        private static readonly object _writeLock = new object();
        private static byte[] _latestNv12;
        private static long _lastWriteTickMs = 0;
        private static Bitmap _reuseWorkBmp = null;

        private static IntPtr _hMap = IntPtr.Zero;
        private static IntPtr _pBase = IntPtr.Zero;
        private static uint _cx = 1280;
        private static uint _cy = 720;
        private static uint[] _offsets = new uint[3];
        private static Stopwatch _sw = Stopwatch.StartNew();

        private static bool InitSharedQueue(uint cx, uint cy, uint fps)
        {
            _cx = cx;
            _cy = cy;
            uint frameSize = cx * cy * 3u / 2u;

            // Verify nobody else (e.g. OBS Virtual Cam already active) holds the queue
            IntPtr existing = OpenFileMappingW(FILE_MAP_READ, false, VIDEO_NAME);
            if (existing != IntPtr.Zero)
            {
                CloseHandle(existing);
                Console.Error.WriteLine("ERR_IN_USE");
                return false;
            }

            uint headerSize = (uint)Marshal.SizeOf(typeof(QueueHeader));
            uint size = Align32(headerSize);
            _offsets[0] = size;
            size = Align32(size + frameSize + FRAME_HEADER_SIZE);
            _offsets[1] = size;
            size = Align32(size + frameSize + FRAME_HEADER_SIZE);
            _offsets[2] = size;
            size = Align32(size + frameSize + FRAME_HEADER_SIZE);

            _hMap = CreateFileMappingW(new IntPtr(-1), IntPtr.Zero, PAGE_READWRITE, 0, size, VIDEO_NAME);
            if (_hMap == IntPtr.Zero)
            {
                Console.Error.WriteLine("ERR_CREATE_MAP:" + Marshal.GetLastWin32Error());
                return false;
            }

            _pBase = MapViewOfFile(_hMap, FILE_MAP_ALL_ACCESS, 0, 0, UIntPtr.Zero);
            if (_pBase == IntPtr.Zero)
            {
                CloseHandle(_hMap);
                _hMap = IntPtr.Zero;
                Console.Error.WriteLine("ERR_MAP_VIEW:" + Marshal.GetLastWin32Error());
                return false;
            }

            // Zero header then populate exact OBS queue_header fields
            byte* p = (byte*)_pBase.ToPointer();
            for (uint i = 0; i < headerSize; i++) p[i] = 0;

            QueueHeader* qh = (QueueHeader*)p;
            qh->write_idx = 0;
            qh->read_idx = 0;
            qh->state = STATE_STARTING;
            qh->offsets[0] = _offsets[0];
            qh->offsets[1] = _offsets[1];
            qh->offsets[2] = _offsets[2];
            qh->type = 0; // SHARED_QUEUE_TYPE_VIDEO
            qh->cx = cx;
            qh->cy = cy;
            qh->interval = (ulong)(10000000L / Math.Max(1u, fps));

            _latestNv12 = new byte[frameSize];
            return true;
        }

        private static void WriteNv12Frame(byte[] nv12)
        {
            if (_pBase == IntPtr.Zero || nv12 == null) return;
            lock (_writeLock)
            {
                if (_pBase == IntPtr.Zero) return;
                byte* basePtr = (byte*)_pBase.ToPointer();
                QueueHeader* qh = (QueueHeader*)basePtr;

                uint inc = qh->write_idx + 1;
                qh->write_idx = inc;
                uint idx = inc % 3u;
                uint off = _offsets[idx];

                // Timestamp in 100ns units (DirectShow standard)
                ulong ts = (ulong)(_sw.ElapsedTicks * 10000000L / Stopwatch.Frequency);
                *(ulong*)(basePtr + off) = ts;

                byte* dstFrame = basePtr + off + FRAME_HEADER_SIZE;
                Marshal.Copy(nv12, 0, (IntPtr)dstFrame, nv12.Length);

                Thread.MemoryBarrier();
                qh->read_idx = inc;
                qh->state = STATE_READY;
                Interlocked.Exchange(ref _lastWriteTickMs, _sw.ElapsedMilliseconds);
            }
        }

        private static void ConvertBitmapToNv12(Bitmap bmp, byte[] dstNv12)
        {
            int w = (int)_cx;
            int h = (int)_cy;
            Bitmap work = bmp;
            if (bmp.Width != w || bmp.Height != h)
            {
                if (_reuseWorkBmp == null || _reuseWorkBmp.Width != w || _reuseWorkBmp.Height != h)
                {
                    if (_reuseWorkBmp != null) _reuseWorkBmp.Dispose();
                    _reuseWorkBmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
                }
                work = _reuseWorkBmp;
                using (Graphics g = Graphics.FromImage(work))
                {
                    g.CompositingMode = CompositingMode.SourceCopy;
                    g.InterpolationMode = InterpolationMode.Bilinear;
                    g.DrawImage(bmp, 0, 0, w, h);
                }
            }

            Rectangle rect = new Rectangle(0, 0, w, h);
            // LockBits converts 24bpp JPEG -> 32bppArgb directly in-place with ZERO extra Bitmap allocation!
            BitmapData bd = work.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            try
            {
                IntPtr srcPtr = bd.Scan0;
                int stride = bd.Stride;
                int yPlaneSize = w * h;

                fixed (byte* dstBase = dstNv12)
                {
                    IntPtr yDstPtr = (IntPtr)dstBase;
                    IntPtr uvDstPtr = (IntPtr)(dstBase + yPlaneSize);

                    // Parallel BT.709 HD RGB -> NV12 conversion (~4x faster, crisp true-to-life 720p colors!)
                    Parallel.For(0, h / 2, yHalf =>
                    {
                        int y = yHalf * 2;
                        byte* srcBase = (byte*)srcPtr.ToPointer();
                        byte* row0 = srcBase + y * stride;
                        byte* row1 = srcBase + (y + 1) * stride;
                        byte* yOut0 = ((byte*)yDstPtr.ToPointer()) + y * w;
                        byte* yOut1 = ((byte*)yDstPtr.ToPointer()) + (y + 1) * w;
                        byte* uvOut = ((byte*)uvDstPtr.ToPointer()) + yHalf * w;

                        for (int x = 0; x < w; x += 2)
                        {
                            int x4 = x << 2;
                            int b00 = row0[x4];     int g00 = row0[x4 + 1]; int r00 = row0[x4 + 2];
                            int b01 = row0[x4 + 4]; int g01 = row0[x4 + 5]; int r01 = row0[x4 + 6];
                            int b10 = row1[x4];     int g10 = row1[x4 + 1]; int r10 = row1[x4 + 2];
                            int b11 = row1[x4 + 4]; int g11 = row1[x4 + 5]; int r11 = row1[x4 + 6];

                            // BT.709 limited-range studio Y (16..235)
                            int y00 = ((47 * r00 + 157 * g00 + 16 * b00 + 128) >> 8) + 16;
                            int y01 = ((47 * r01 + 157 * g01 + 16 * b01 + 128) >> 8) + 16;
                            int y10 = ((47 * r10 + 157 * g10 + 16 * b10 + 128) >> 8) + 16;
                            int y11 = ((47 * r11 + 157 * g11 + 16 * b11 + 128) >> 8) + 16;

                            yOut0[x] = (byte)(y00 < 16 ? 16 : (y00 > 235 ? 235 : y00));
                            yOut0[x + 1] = (byte)(y01 < 16 ? 16 : (y01 > 235 ? 235 : y01));
                            yOut1[x] = (byte)(y10 < 16 ? 16 : (y10 > 235 ? 235 : y10));
                            yOut1[x + 1] = (byte)(y11 < 16 ? 16 : (y11 > 235 ? 235 : y11));

                            int rAvg = (r00 + r01 + r10 + r11) >> 2;
                            int gAvg = (g00 + g01 + g10 + g11) >> 2;
                            int bAvg = (b00 + b01 + b10 + b11) >> 2;

                            // BT.709 studio Cb/Cr (16..240)
                            int u = ((-26 * rAvg - 87 * gAvg + 112 * bAvg + 128) >> 8) + 128;
                            int v = ((112 * rAvg - 102 * gAvg - 10 * bAvg + 128) >> 8) + 128;

                            uvOut[x] = (byte)(u < 16 ? 16 : (u > 240 ? 240 : u));
                            uvOut[x + 1] = (byte)(v < 16 ? 16 : (v > 240 ? 240 : v));
                        }
                    });
                }
            }
            finally
            {
                work.UnlockBits(bd);
            }
        }

        private static void RenderStandbyFrame()
        {
            using (Bitmap bmp = new Bitmap((int)_cx, (int)_cy, PixelFormat.Format32bppArgb))
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.FromArgb(14, 16, 26));
                using (LinearGradientBrush br = new LinearGradientBrush(new Rectangle(0, 0, (int)_cx, (int)_cy), Color.FromArgb(24, 18, 48), Color.FromArgb(10, 14, 24), 45f))
                {
                    g.FillRectangle(br, 0, 0, (int)_cx, (int)_cy);
                }
                using (Font fTitle = new Font("Segoe UI", 36, FontStyle.Bold))
                using (Font fSub = new Font("Segoe UI", 18, FontStyle.Regular))
                using (SolidBrush bMain = new SolidBrush(Color.FromArgb(196, 181, 253)))
                using (SolidBrush bSub = new SolidBrush(Color.FromArgb(148, 163, 184)))
                {
                    StringFormat sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
                    g.DrawString("StreamPulse Cam LIVE", fTitle, bMain, new RectangleF(0, _cy * 0.36f, _cx, 70), sf);
                    g.DrawString("Warte auf Webcam-Bild aus StreamPulse Studio...", fSub, bSub, new RectangleF(0, _cy * 0.48f, _cx, 45), sf);
                }
                ConvertBitmapToNv12(bmp, _latestNv12);
                WriteNv12Frame(_latestNv12);
            }
        }

        private static bool ReadExact(Stream s, byte[] buf, int count)
        {
            int offset = 0;
            while (offset < count)
            {
                int n = s.Read(buf, offset, count - offset);
                if (n <= 0) return false;
                offset += n;
            }
            return true;
        }

        private static void CloseQueue()
        {
            lock (_writeLock)
            {
                if (_pBase != IntPtr.Zero)
                {
                    QueueHeader* qh = (QueueHeader*)_pBase.ToPointer();
                    qh->state = STATE_STOPPING;
                    Thread.MemoryBarrier();
                    UnmapViewOfFile(_pBase);
                    _pBase = IntPtr.Zero;
                }
                if (_hMap != IntPtr.Zero)
                {
                    CloseHandle(_hMap);
                    _hMap = IntPtr.Zero;
                }
            }
        }

        public static int Main(string[] args)
        {
            uint cx = 1280, cy = 720, fps = 30;
            if (args.Length >= 2) { uint.TryParse(args[0], out cx); uint.TryParse(args[1], out cy); }
            if (args.Length >= 3) { uint.TryParse(args[2], out fps); }
            if (cx < 320 || cx > 1920) cx = 1280;
            if (cy < 240 || cy > 1080) cy = 720;
            cx = (cx / 2u) * 2u;
            cy = (cy / 2u) * 2u;
            if (fps < 15 || fps > 60) fps = 30;

            Console.CancelKeyPress += (s, e) => { _running = false; };
            AppDomain.CurrentDomain.ProcessExit += (s, e) => { _running = false; CloseQueue(); };

            timeBeginPeriod(1);
            if (!InitSharedQueue(cx, cy, fps))
            {
                timeEndPeriod(1);
                return 2;
            }

            RenderStandbyFrame();
            Console.WriteLine("VCAM_READY " + cx + " " + cy + " " + fps);
            Console.Out.Flush();

            // Keep-alive repeater thread: prevents OBS DirectShow dup_counter==10 timeout if source pauses briefly!
            Thread keeper = new Thread(() =>
            {
                while (_running)
                {
                    Thread.Sleep(33);
                    if (!_running) break;
                    long lastTick = Interlocked.Read(ref _lastWriteTickMs);
                    if (_sw.ElapsedMilliseconds - lastTick >= 45)
                    {
                        byte[] snap;
                        lock (_writeLock) { snap = _latestNv12; }
                        if (snap != null) WriteNv12Frame(snap);
                    }
                }
            });
            keeper.IsBackground = true;
            keeper.Start();

            try
            {
                Stream stdin = Console.OpenStandardInput();
                byte[] lenBuf = new byte[4];
                byte[] scratchNv12 = new byte[cx * cy * 3u / 2u];
                byte[] payload = new byte[256 * 1024];

                while (_running)
                {
                    if (!ReadExact(stdin, lenBuf, 4)) break;
                    int len = BitConverter.ToInt32(lenBuf, 0);
                    if (len <= 0) break;
                    if (len > 8 * 1024 * 1024) break;

                    if (payload.Length < len) payload = new byte[len];
                    if (!ReadExact(stdin, payload, len)) break;

                    try
                    {
                        using (MemoryStream ms = new MemoryStream(payload, 0, len, false))
                        using (Bitmap bmp = new Bitmap(ms))
                        {
                            ConvertBitmapToNv12(bmp, scratchNv12);
                            // Lock-safe zero-copy double-buffer pointer swap (eliminates green/magenta torn frames!)
                            byte[] readyFrame;
                            lock (_writeLock)
                            {
                                byte[] prev = _latestNv12;
                                _latestNv12 = scratchNv12;
                                scratchNv12 = prev;
                                readyFrame = _latestNv12;
                            }
                            WriteNv12Frame(readyFrame);
                        }
                    }
                    catch
                    {
                        // Ignore malformed partial frame without crashing stream
                    }
                }
            }
            catch { }
            finally
            {
                _running = false;
                CloseQueue();
                if (_reuseWorkBmp != null) { try { _reuseWorkBmp.Dispose(); } catch { } _reuseWorkBmp = null; }
                timeEndPeriod(1);
            }
            return 0;
        }
    }
}
