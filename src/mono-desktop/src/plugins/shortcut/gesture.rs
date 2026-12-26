//! Pure gesture arbitration for one registered physical chord. No OS or UI.
use std::collections::BTreeMap;
const DOUBLE_MS:u64=250;
const HOLD_MS:u64=500;
const REPEAT_MS:u64=100;

#[derive(Clone,Debug)]
pub(super) struct Action {pub id:String,pub global:bool,pub repeat:bool}
#[derive(Default,Clone,Debug)]
pub(super) struct Group {pub single:Option<Action>,pub double:Option<Action>,pub hold:Option<Action>}
impl Group{
 pub fn actions(&self)->impl Iterator<Item=&Action>{self.single.iter().chain(self.double.iter()).chain(self.hold.iter())}
 pub fn has_global(&self)->bool{self.actions().any(|a|a.global)}
 fn scoped(&self,focused:bool)->Self{let select=|a:&Option<Action>|a.as_ref().filter(|a|focused||a.global).cloned();Self{single:select(&self.single),double:select(&self.double),hold:select(&self.hold)}}
}
struct Press{group:Group,start:u64,consumed:bool,next_repeat:Option<u64>}
struct Tap{single:Option<Action>,double:Action,until:u64}
#[derive(Default)]
pub(super) struct Engine {presses:BTreeMap<i32,Press>,taps:BTreeMap<i32,Tap>}
impl Engine{
 pub fn clear(&mut self){self.presses.clear();self.taps.clear();}
 fn flush_taps(&mut self,now:u64,out:&mut Vec<String>){let expired:Vec<_>=self.taps.iter().filter(|(_,tap)|tap.until<=now).map(|(id,_)|*id).collect();for id in expired{if let Some(action)=self.taps.remove(&id).and_then(|tap|tap.single){out.push(action.id);}}}
 fn release(&mut self,id:i32,now:u64,out:&mut Vec<String>){let Some(press)=self.presses.remove(&id)else{return;};if press.consumed{return;}if let Some(double)=press.group.double{self.taps.insert(id,Tap{single:press.group.single,double,until:now+DOUBLE_MS});}else if let Some(single)=press.group.single{out.push(single.id);}}
 pub fn press(&mut self,id:i32,group:&Group,focused:bool,now:u64)->Vec<String>{
  let mut out=Vec::new();self.flush_taps(now,&mut out);
  // RegisterHotKey uses MOD_NOREPEAT. A second WM_HOTKEY proves a new
  // physical press, even if the first release was between polling ticks.
  if self.presses.contains_key(&id){self.release(id,now,&mut out);}
  let group=group.scoped(focused);if group.actions().next().is_none(){return out;}
  let mut consumed=false;
  if let Some(tap)=self.taps.remove(&id){
   if group.double.as_ref().is_some_and(|a|a.id==tap.double.id)&&now<tap.until{out.push(tap.double.id);consumed=true;}
   else if let Some(action)=tap.single{out.push(action.id);}
  }
  self.presses.insert(id,Press{group,start:now,consumed,next_repeat:None});out
 }
 pub fn tick(&mut self,now:u64,mut down:impl FnMut(i32)->bool)->Vec<String>{
  let mut out=Vec::new();self.flush_taps(now,&mut out);
  let ids=self.presses.keys().copied().collect::<Vec<_>>();
  for id in ids{
   if !down(id){self.release(id,now,&mut out);continue;}
   let press=self.presses.get_mut(&id).unwrap();
   if !press.consumed&&now.saturating_sub(press.start)>=HOLD_MS{
    if let Some(hold)=&press.group.hold{out.push(hold.id.clone());press.consumed=true;if hold.repeat{press.next_repeat=Some(now+REPEAT_MS);}}
   }else if press.next_repeat.is_some_and(|time|time<=now){if let Some(hold)=&press.group.hold{out.push(hold.id.clone());press.next_repeat=Some(now+REPEAT_MS);}}
  }
  out
 }
 pub fn wait_ms(&self,now:u64)->u32{if !self.presses.is_empty(){8}else{self.taps.values().map(|tap|tap.until.saturating_sub(now) as u32).min().unwrap_or(u32::MAX)}}
}
#[cfg(test)]mod tests{
 use super::*;
 fn a(id:&str,global:bool,repeat:bool)->Option<Action>{Some(Action{id:id.into(),global,repeat})}
 fn all()->Group{Group{single:a("single",true,false),double:a("double",true,false),hold:a("hold",true,true)}}
 #[test]fn single_double_hold_repeat_and_release_are_exclusive(){
  let g=all();let mut e=Engine::default();assert!(e.press(1,&g,false,0).is_empty());assert!(e.tick(20,|_|false).is_empty());assert!(e.tick(269,|_|false).is_empty());assert_eq!(e.tick(270,|_|false),["single"]);
  assert!(e.press(1,&g,false,300).is_empty());assert!(e.tick(320,|_|false).is_empty());assert_eq!(e.press(1,&g,false,380),["double"]);assert!(e.tick(400,|_|false).is_empty());assert!(e.tick(800,|_|false).is_empty());
  assert!(e.press(1,&g,false,1_000).is_empty());assert!(e.tick(1499,|_|true).is_empty());assert_eq!(e.tick(1500,|_|true),["hold"]);assert!(e.tick(1599,|_|true).is_empty());assert_eq!(e.tick(1600,|_|true),["hold"]);assert!(e.tick(1630,|_|false).is_empty());assert!(e.tick(1800,|_|false).is_empty());
 }
 #[test]fn mixed_scope_only_uses_local_gesture_when_desktop_focused(){let g=Group{single:a("single",true,false),double:a("local-double",false,false),hold:None};let mut e=Engine::default();assert!(e.press(1,&g,false,0).is_empty());assert!(e.tick(10,|_|true).is_empty());assert_eq!(e.tick(20,|_|false),["single"]);assert!(e.press(1,&g,true,100).is_empty());e.tick(120,|_|false);assert_eq!(e.press(1,&g,true,180),["local-double"]);e.clear();assert_eq!(e.wait_ms(200),u32::MAX);assert!(e.tick(200,|_|false).is_empty());}
 #[test]fn single_only_waits_for_release(){let g=Group{single:a("single",true,false),double:None,hold:None};let mut e=Engine::default();assert!(e.press(1,&g,false,0).is_empty());assert!(e.tick(600,|_|true).is_empty());assert_eq!(e.tick(610,|_|false),["single"]);assert!(e.tick(800,|_|false).is_empty());}
 #[test]fn hold_without_repeat_fires_once(){let g=Group{single:None,double:None,hold:a("hold",true,false)};let mut e=Engine::default();e.press(1,&g,false,0);assert_eq!(e.tick(500,|_|true),["hold"]);assert!(e.tick(1000,|_|true).is_empty());assert!(e.tick(1100,|_|false).is_empty());}
}
