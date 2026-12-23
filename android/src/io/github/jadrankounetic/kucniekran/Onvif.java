package io.github.jadrankounetic.kucniekran;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.URL;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Asks the camera (ONVIF) for the addresses of its video. No Android classes. */
final class Onvif {
  static final int[] PORTS = { 80, 8080, 8899, 8000, 5000, 2020, 10080, 6688 };
  private static final String T = "http://www.onvif.org/ver10/";
  private final String host, user, pass; private String created;
  Onvif(String host, String user, String pass) { this.host = host; this.user = user; this.pass = pass; }

  List<String> find(int... ports) {
    List<String> out = new ArrayList<String>();
    for (int port : ports.length > 0 ? ports : PORTS) {
      try {
        Socket s = new Socket(); try { s.connect(new InetSocketAddress(host, port), 700); } finally { s.close(); }
        String dev = "http://" + host + ":" + port + "/onvif/device_service";
        String t; try { t = call(dev, "<GetSystemDateAndTime xmlns=\"" + T + "device/wsdl\"/>", false); } catch (IOException e) { t = ""; }
        created = clock(t);
        String media = null;
        try { Matcher m = Pattern.compile("<(?:\\w+:)?Media>.*?<(?:\\w+:)?XAddr>([^<]+)<", Pattern.DOTALL).matcher(call(dev, "<GetCapabilities xmlns=\"" + T + "device/wsdl\"><Category>Media</Category></GetCapabilities>", true)); if (m.find()) media = here(m.group(1).trim()); } catch (IOException e) { /* the usual address below */ }
        if (media == null) media = "http://" + host + ":" + port + "/onvif/media_service";
        Matcher m = Pattern.compile("<(?:\\w+:)?Profiles\\b[^>]*?\\btoken=\"([^\"]+)\"").matcher(call(media, "<GetProfiles xmlns=\"" + T + "media/wsdl\"/>", true));
        while (m.find() && out.size() < 4) {
          String r = call(media, "<GetStreamUri xmlns=\"" + T + "media/wsdl\"><StreamSetup><Stream xmlns=\"" + T + "schema\">RTP-Unicast</Stream><Transport xmlns=\"" + T + "schema\"><Protocol>RTSP</Protocol></Transport></StreamSetup><ProfileToken>" + m.group(1) + "</ProfileToken></GetStreamUri>", true);
          Matcher u = Pattern.compile("<(?:\\w+:)?Uri>([^<]+)<").matcher(r);
          if (u.find()) { String x = here(u.group(1).trim().replace("&amp;", "&")); if (x.startsWith("rtsp://") && !out.contains(x)) out.add(x); }
        }
        if (!out.isEmpty()) return out;
      } catch (Exception e) { /* the next port */ }
    }
    return out;
  }
  private String here(String url) { // a camera can report an old address of its own
    URI u = URI.create(url); return u.getScheme() + "://" + host + (u.getPort() > 0 ? ":" + u.getPort() : "") + (u.getRawPath() == null ? "" : u.getRawPath()) + (u.getRawQuery() == null ? "" : "?" + u.getRawQuery());
  }
  private static String clock(String xml) { // signed requests need the camera's own time, which is often wrong
    Matcher u = Pattern.compile("UTCDateTime>.*?Hour>(\\d+)<.*?Minute>(\\d+)<.*?Second>(\\d+)<.*?Year>(\\d+)<.*?Month>(\\d+)<.*?Day>(\\d+)<", Pattern.DOTALL).matcher(xml);
    if (u.find()) return String.format(Locale.ROOT, "%04d-%02d-%02dT%02d:%02d:%02dZ", Integer.parseInt(u.group(4)), Integer.parseInt(u.group(5)), Integer.parseInt(u.group(6)), Integer.parseInt(u.group(1)), Integer.parseInt(u.group(2)), Integer.parseInt(u.group(3)));
    java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.ROOT); f.setTimeZone(java.util.TimeZone.getTimeZone("UTC")); return f.format(new java.util.Date());
  }
  private static String esc(String s) { return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"); }
  private String call(String url, String body, boolean auth) throws IOException {
    String head = "";
    if (auth && !user.isEmpty()) try {
      byte[] n = new byte[16]; new SecureRandom().nextBytes(n);
      MessageDigest d = MessageDigest.getInstance("SHA-1"); d.update(n); d.update(created.getBytes("UTF-8")); d.update(pass.getBytes("UTF-8"));
      head = "<s:Header><Security s:mustUnderstand=\"1\" xmlns=\"http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd\"><UsernameToken><Username>" + esc(user) + "</Username><Password Type=\"http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest\">" + B64.enc(d.digest())
        + "</Password><Nonce EncodingType=\"http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary\">" + B64.enc(n) + "</Nonce><Created xmlns=\"http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd\">" + created + "</Created></UsernameToken></Security></s:Header>";
    } catch (java.security.NoSuchAlgorithmException e) { throw new IOException(e.getMessage()); }
    byte[] b = ("<?xml version=\"1.0\" encoding=\"UTF-8\"?><s:Envelope xmlns:s=\"http://www.w3.org/2003/05/soap-envelope\">" + head + "<s:Body>" + body + "</s:Body></s:Envelope>").getBytes("UTF-8");
    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
    c.setConnectTimeout(3000); c.setReadTimeout(5000); c.setInstanceFollowRedirects(false); c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/soap+xml; charset=utf-8");
    try {
      c.getOutputStream().write(b);
      if (c.getResponseCode() != 200) throw new IOException("ONVIF " + c.getResponseCode());
      InputStream in = c.getInputStream(); ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] k = new byte[8192]; int n;
      while ((n = in.read(k)) > 0 && o.size() < 1 << 20) o.write(k, 0, n);
      return o.toString("UTF-8");
    } finally { c.disconnect(); }
  }
}
