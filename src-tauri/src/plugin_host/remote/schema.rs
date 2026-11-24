use serde_json::Value;

// A bounded JSON Schema subset. Unsupported keywords are rejected at activation.
#[derive(Clone)]
pub(crate) struct Schema(Value);
fn kind(value:&str)->bool{matches!(value,"null"|"boolean"|"string"|"number"|"integer"|"object"|"array")}
fn type_definition(value:&Value)->bool{
 if let Some(value)=value.as_str(){return kind(value);}let Some(values)=value.as_array()else{return false;};values.len()==2 && values[0]!=values[1] && values.iter().all(|value|value.as_str().is_some_and(kind)) && values.iter().any(|value|value.as_str()==Some("null"))
}
fn type_matches(kind:&str,value:&Value)->bool{match kind{"null"=>value.is_null(),"boolean"=>value.is_boolean(),"string"=>value.is_string(),"object"=>value.is_object(),"array"=>value.is_array(),"number"=>value.as_f64().is_some_and(f64::is_finite),"integer"=>value.as_f64().is_some_and(|n|n.is_finite() && n.fract()==0.0 && n.abs()<=9_007_199_254_740_991.0),_=>false}}
impl Schema {
 pub(crate) fn parse(value:&Value)->Option<Self>{let mut budget=4096;definition(value,0,&mut budget).then(||Self(value.clone()))}
 pub(crate) fn accepts(&self,value:&Value)->bool{let mut budget=100_000;matches_value(&self.0,value,0,&mut budget)}
}
fn definition(value:&Value,depth:usize,budget:&mut usize)->bool{
 if depth>16 || *budget==0{return false;}*budget-=1;
 let Some(object)=value.as_object() else{return false;};
 for (key,value) in object{match key.as_str(){
  "type"=>{if !type_definition(value){return false;}},
  "properties"=>{let Some(properties)=value.as_object() else{return false;};if properties.len()>64 || !properties.values().all(|schema|definition(schema,depth+1,budget)){return false;}},
  "items"=>{if !definition(value,depth+1,budget){return false;}},
  "required"=>{let Some(keys)=value.as_array() else{return false;};if keys.len()>64 || !keys.iter().all(Value::is_string) || keys.iter().enumerate().any(|(i,key)|keys[..i].contains(key)){return false;}},
  "additionalProperties"=>{if !value.is_boolean(){return false;}},
  "minLength"|"maxLength"|"minItems"|"maxItems"=>{if value.as_u64().is_none_or(|n|n>1_048_576){return false;}},
  "minimum"|"maximum"=>{if !value.as_f64().is_some_and(f64::is_finite){return false;}},
  "enum"=>{if !value.as_array().is_some_and(|items|!items.is_empty() && items.len()<=64){return false;}},
  "const"=>(),
  "title"|"description"=>{if !value.as_str().is_some_and(|text|text.len()<=4096){return false;}},
  _=>return false,
 }}
 for (min,max) in [("minLength","maxLength"),("minItems","maxItems"),("minimum","maximum")]{if let (Some(min),Some(max))=(value[min].as_f64(),value[max].as_f64()){if min>max{return false;}}}
 true
}
fn matches_value(schema:&Value,value:&Value,depth:usize,budget:&mut usize)->bool{
 if depth>64 || *budget==0{return false;}*budget-=1;
 if let Some(types)=schema.get("type"){let accepted=if let Some(kind)=types.as_str(){type_matches(kind,value)}else{types.as_array().is_some_and(|types|types.iter().any(|kind|kind.as_str().is_some_and(|kind|type_matches(kind,value))))};if !accepted{return false;}}
 if schema.get("const").is_some_and(|expected|expected!=value) || schema["enum"].as_array().is_some_and(|items|!items.contains(value)){return false;}
 if let Some(number)=value.as_f64(){if schema["minimum"].as_f64().is_some_and(|min|number<min) || schema["maximum"].as_f64().is_some_and(|max|number>max){return false;}}
 let bounds=|size:usize,min:&str,max:&str|!schema[min].as_u64().is_some_and(|n|size<(n as usize)) && !schema[max].as_u64().is_some_and(|n|size>(n as usize));
 if let Some(text)=value.as_str(){if !bounds(text.chars().count(),"minLength","maxLength"){return false;}}
 if let Some(items)=value.as_array(){if !bounds(items.len(),"minItems","maxItems"){return false;}for item in items{if !matches_value(schema.get("items").unwrap_or(&Value::Null),item,depth+1,budget){return false;}}}
 if let Some(object)=value.as_object(){
  if schema["required"].as_array().is_some_and(|keys|keys.iter().any(|key|!object.contains_key(key.as_str().unwrap()))){return false;}
  for (key,value) in object{let property=schema["properties"].get(key);if property.is_none() && schema["additionalProperties"]==false{return false;}if !matches_value(property.unwrap_or(&Value::Null),value,depth+1,budget){return false;}}
 }
 true
}


