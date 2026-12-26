cmake_minimum_required(VERSION 3.21)
project(AskSolverWindow LANGUAGES C CXX)

set(USE_ATL OFF)
set(USE_SANDBOX ON)
set(CEF_DEBUG_INFO_FLAG "/Z7" CACHE STRING "")
list(APPEND CMAKE_MODULE_PATH "${CEF_ROOT}/cmake")
find_package(CEF REQUIRED)

# Use the matching, locally compiled CEF wrapper, never a system browser.
if(NOT WIN32 OR NOT CMAKE_SIZEOF_VOID_P EQUAL 8 OR NOT EXISTS "${CEF_WRAPPER}")
  message(FATAL_ERROR "Expected Windows x64 and the matching CEF wrapper library")
endif()
add_library(AskSolverWindow SHARED window.cc)
SET_LIBRARY_TARGET_PROPERTIES(AskSolverWindow)
target_link_libraries(AskSolverWindow PRIVATE "${CEF_WRAPPER}" "${CEF_LIB_RELEASE}" ${CEF_STANDARD_LIBS} user32.lib ole32.lib oleaut32.lib uuid.lib)
