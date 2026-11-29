Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MihrabVoiceTyping {
 [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION data; }
 [StructLayout(LayoutKind.Explicit)] public struct UNION {
  [FieldOffset(0)] public KEYBOARD key;
  [FieldOffset(0)] public MOUSE mouse;
 }
 [StructLayout(LayoutKind.Sequential)] public struct KEYBOARD { public ushort vk,scan; public uint flags,time; public UIntPtr extra; }
 [StructLayout(LayoutKind.Sequential)] public struct MOUSE { public int x,y; public uint mouseData,flags,time; public UIntPtr extra; }
 [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,INPUT[] inputs,int size);
 public static void Open() {
  INPUT[] keys=new INPUT[4];
  for(int i=0;i<4;i++)keys[i].type=1;
  keys[0].data.key.vk=0x5B; keys[1].data.key.vk=0x48;
  keys[2].data.key.vk=0x48; keys[2].data.key.flags=2;
  keys[3].data.key.vk=0x5B; keys[3].data.key.flags=2;
  if(SendInput(4,keys,Marshal.SizeOf(typeof(INPUT)))!=4)throw new InvalidOperationException("Unable to open Windows voice typing");
 }
}
'@
[MihrabVoiceTyping]::Open()
