package android.view;

/** Only for compiling against the old android.jar (the real class exists since Android 7/8). Not packed into the app. */
public final class PixelCopy {
  public static final int SUCCESS = 0;
  public interface OnPixelCopyFinishedListener { void onPixelCopyFinished(int copyResult); }
  public static void request(SurfaceView source, android.graphics.Bitmap dest, OnPixelCopyFinishedListener listener, android.os.Handler listenerThread) { }
}
